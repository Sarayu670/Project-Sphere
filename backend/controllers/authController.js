const Student = require('../models/Student');
const Guide = require('../models/Guide');
const Admin = require('../models/Admin');
const PasswordReset = require('../models/PasswordReset');
const generateToken = require('../utils/generateToken');
const crypto = require('crypto');
const { sendPasswordResetOtp, verifySmtpConnection } = require('../utils/mailer');

const passwordResetModels = { student: Student, guide: Guide, admin: Admin };
const otpLifetimeMs = 5 * 60 * 1000;
const resendCooldownMs = 60 * 1000;
const resetAuthorizationLifetimeMs = 10 * 60 * 1000;
const passwordResetMessage = 'If an account matches those details, a password reset code will be sent to its email address.';
const missingSmtpConfiguration = () => (
  ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'].filter((key) => !process.env[key])
);
const isPasswordResetRole = (role) => Object.prototype.hasOwnProperty.call(passwordResetModels, role);
const ensureSmtpReady = async (res) => {
  const missingSmtp = missingSmtpConfiguration();
  if (missingSmtp.length > 0) {
    res.status(503).json({
      success: false,
      message: `Email delivery is not configured. Add ${missingSmtp.join(', ')} to backend/.env.`
    });
    return false;
  }

  try {
    await verifySmtpConnection();
    return true;
  } catch (error) {
    console.error('[AUTH] SMTP connection verification failed:', error.code || error.name);
    res.status(503).json({
      success: false,
      message: 'Email delivery is unavailable. Check SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS, and SMTP_FROM in backend/.env.'
    });
    return false;
  }
};

const hashResetValue = (value) => {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET must be configured to protect password reset credentials.');
  }
  return crypto.createHmac('sha256', process.env.JWT_SECRET).update(value).digest('hex');
};

const normalizeEmail = (email) => email.trim().toLowerCase();

const findPasswordResetUser = (role, email) => {
  const User = passwordResetModels[role];
  return User.findOne({ email: normalizeEmail(email) });
};

const issuePasswordResetOtp = async (user, role, email) => {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const now = Date.now();
  const otpHash = hashResetValue(otp);
  let reset;
  try {
    reset = await PasswordReset.findOneAndUpdate(
      {
        userId: user._id,
        role,
        $or: [
          { resendAvailableAt: { $exists: false } },
          { resendAvailableAt: { $lte: new Date(now) } },
          { expiresAt: { $lte: new Date(now) } }
        ]
      },
      {
        $set: {
          email,
          otpHash,
          attempts: 0,
          expiresAt: new Date(now + otpLifetimeMs),
          resendAvailableAt: new Date(now + resendCooldownMs),
          verifiedAt: null,
          resetTokenHash: null,
          resetExpiresAt: null
        }
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    if (error.code === 11000) return false;
    throw error;
  }

  try {
    await sendPasswordResetOtp(email, user.name, otp);
  } catch (error) {
    try {
      await PasswordReset.deleteOne({ _id: reset._id, otpHash });
    } catch (cleanupError) {
      console.error('[AUTH] Could not clear an unsent password reset code:', cleanupError.code || cleanupError.name);
    }
    console.error('[AUTH] Could not send password reset email:', error.code || error.name);
  }
  return true;
};

// @desc    Register student
// @route   POST /api/auth/register/student
exports.registerStudent = async (req, res) => {
  try {
    return res.status(403).json({
      success: false,
      message: 'Student registration is currently disabled. Please contact your administrator.'
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Register guide
// @route   POST /api/auth/register/guide
exports.registerGuide = async (req, res) => {
  try {
    const { name, email, password, department, specialization } = req.body;

    // Email domain validation
    // Password complexity validation - Relaxed
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    const existingGuide = await Guide.findOne({ email });
    if (existingGuide) {
      return res.status(400).json({ success: false, message: 'Email already exists' });
    }

    const guide = await Guide.create({ name, email, password, department, specialization });
    const token = generateToken(guide._id, 'guide');

    res.status(201).json({
      success: true,
      token,
      user: { id: guide._id, name: guide.name, email: guide.email, role: 'guide' }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Register admin
// @route   POST /api/auth/register/admin
exports.registerAdmin = async (req, res) => {
  try {
    const { name, email, password, department } = req.body;

    // Email domain validation
    if (!email.endsWith('@gmail.com') && !email.endsWith('.ac.in')) {
      return res.status(400).json({ success: false, message: 'Please use a valid @gmail.com or GNITS (.ac.in) email address' });
    }

    // Password complexity validation - Relaxed
    if (password.length < 6) {
      return res.status(400).json({
        success: false,
        message: 'Password must be at least 6 characters long.'
      });
    }

    const existingAdmin = await Admin.findOne({ email });
    if (existingAdmin) {
      return res.status(400).json({ success: false, message: 'Email already exists' });
    }

    const admin = await Admin.create({ name, email, password, department });
    const token = generateToken(admin._id, 'admin');

    res.status(201).json({
      success: true,
      token,
      user: { id: admin._id, name: admin.name, email: admin.email, role: 'admin' }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Login user (auto-detect role)
// @route   POST /api/auth/login
exports.login = async (req, res) => {
  try {
    const { email, password, role } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Please provide email and password' });
    }

    // Role is REQUIRED and must match exactly
    if (!role) {
      return res.status(400).json({ success: false, message: 'Please select a role' });
    }

    if (!['student', 'guide', 'admin'].includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid role specified' });
    }

    let user;
    let userRole;

    // Search only in the specified role's collection
    if (role === 'student') {
      // For students, check email or rollNumber
      const loginTerm = email.trim();
      user = await Student.findOne({
        $or: [
          { email: loginTerm.toLowerCase() },
          { rollNumber: { $regex: new RegExp(`^${loginTerm}$`, 'i') } }
        ]
      }).select('+password');
      userRole = 'student';
    } else if (role === 'guide') {
      const loginTerm = email.trim().toLowerCase();
      user = await Guide.findOne({ email: loginTerm }).select('+password');
      userRole = 'guide';
    } else if (role === 'admin') {
      user = await Admin.findOne({ email }).select('+password');
      userRole = 'admin';
    }

    if (!user) {
      console.log(`[AUTH] No ${role} account found for email: "${email}"`);
      return res.status(401).json({ success: false, message: `No ${role} account found with these credentials` });
    }

    console.log(`[AUTH] Found user: name="${user.name}", email="${user.email}", role="${role}"`);
    console.log(`[AUTH] Password from request: "${password}"`);
    console.log(`[AUTH] Stored hash: "${user.password}"`);
    
    const bcryptDirect = require('bcryptjs');
    const directMatch = await bcryptDirect.compare(password, user.password);
    console.log(`[AUTH] Direct bcrypt.compare result: ${directMatch}`);
    
    const isMatch = await user.matchPassword(password);
    console.log(`[AUTH] matchPassword result: ${isMatch}`);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Invalid credentials' });
    }

    const token = generateToken(user._id, userRole);

    res.status(200).json({
      success: true,
      token,
      user: { id: user._id, name: user.name, email: user.email, role: userRole }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Get current logged in user
// @route   GET /api/auth/me
exports.getMe = async (req, res) => {
  try {
    res.status(200).json({
      success: true,
      user: { id: req.user._id, name: req.user.name, email: req.user.email, role: req.user.role }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// @desc    Request a password reset OTP
// @route   POST /api/auth/forgot-password/request
exports.requestPasswordResetOtp = async (req, res) => {
  try {
    const { email, role } = req.body;
    if (typeof email !== 'string' || !email.trim() || !isPasswordResetRole(role)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address and role.' });
    }

    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address and role.' });
    }

    if (!await ensureSmtpReady(res)) return;

    const user = await findPasswordResetUser(role, normalizedEmail);
    if (user) {
      const currentReset = await PasswordReset.findOne({ userId: user._id, role });
      const now = Date.now();
      if (!currentReset || currentReset.expiresAt.getTime() <= now || currentReset.resendAvailableAt.getTime() <= now) {
        await issuePasswordResetOtp(user, role, normalizedEmail);
      }
    }

    res.status(202).json({ success: true, message: passwordResetMessage });
  } catch (error) {
    console.error('[AUTH] Password reset request failed:', error.name, error.code || '');
    res.status(500).json({ success: false, message: 'Unable to process the password reset request.' });
  }
};

// @desc    Resend a password reset OTP
// @route   POST /api/auth/forgot-password/resend
exports.resendPasswordResetOtp = async (req, res) => {
  try {
    const { email, role } = req.body;
    if (typeof email !== 'string' || !email.trim() || !isPasswordResetRole(role)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address and role.' });
    }

    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({ success: false, message: 'Please provide a valid email address and role.' });
    }

    if (!await ensureSmtpReady(res)) return;

    const user = await findPasswordResetUser(role, normalizedEmail);
    if (user) {
      const currentReset = await PasswordReset.findOne({ userId: user._id, role });
      if (!currentReset || currentReset.resendAvailableAt.getTime() <= Date.now()) {
        await issuePasswordResetOtp(user, role, normalizedEmail);
      }
    }

    res.status(202).json({ success: true, message: passwordResetMessage });
  } catch (error) {
    console.error('[AUTH] Password reset resend failed:', error.name, error.code || '');
    res.status(500).json({ success: false, message: 'Unable to process the password reset request.' });
  }
};

// @desc    Verify a password reset OTP
// @route   POST /api/auth/forgot-password/verify
exports.verifyPasswordResetOtp = async (req, res) => {
  try {
    const { email, role, otp } = req.body;
    if (typeof email !== 'string' || !isPasswordResetRole(role) || typeof otp !== 'string' || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ success: false, message: 'Invalid or expired code.' });
    }

    const reset = await PasswordReset.findOne({
      email: normalizeEmail(email),
      role,
      expiresAt: { $gt: new Date() },
      verifiedAt: null
    });

    if (!reset || reset.attempts >= 5) {
      return res.status(400).json({ success: false, message: 'Invalid or expired code.' });
    }

    if (hashResetValue(otp) !== reset.otpHash) {
      await PasswordReset.findOneAndUpdate(
        { _id: reset._id, verifiedAt: null, attempts: { $lt: 5 }, expiresAt: { $gt: new Date() } },
        { $inc: { attempts: 1 } }
      );
      return res.status(400).json({ success: false, message: 'Invalid or expired code.' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetExpiresAt = new Date(Date.now() + resetAuthorizationLifetimeMs);
    const verifiedReset = await PasswordReset.findOneAndUpdate(
      { _id: reset._id, otpHash: reset.otpHash, verifiedAt: null, attempts: { $lt: 5 }, expiresAt: { $gt: new Date() } },
      {
        $set: {
          verifiedAt: new Date(),
          resetTokenHash: hashResetValue(resetToken),
          resetExpiresAt,
          expiresAt: resetExpiresAt
        },
        $unset: { otpHash: 1 }
      },
      { new: true }
    );

    if (!verifiedReset) {
      return res.status(400).json({ success: false, message: 'Invalid or expired code.' });
    }

    res.status(200).json({ success: true, resetToken });
  } catch (error) {
    console.error('[AUTH] Password reset code verification failed:', error.name, error.code || '');
    res.status(500).json({ success: false, message: 'Unable to verify the code.' });
  }
};

// @desc    Set a new password using verified reset authorization
// @route   POST /api/auth/forgot-password/reset
exports.completePasswordReset = async (req, res) => {
  try {
    const { email, role, resetToken, newPassword } = req.body;
    if (
      typeof email !== 'string' ||
      !isPasswordResetRole(role) ||
      typeof resetToken !== 'string' ||
      !/^[a-f0-9]{64}$/.test(resetToken) ||
      typeof newPassword !== 'string' ||
      newPassword.length < 6 ||
      newPassword.length > 128
    ) {
      return res.status(400).json({ success: false, message: 'Invalid password reset details.' });
    }

    const reset = await PasswordReset.findOneAndDelete({
      email: normalizeEmail(email),
      role,
      resetTokenHash: hashResetValue(resetToken),
      resetExpiresAt: { $gt: new Date() }
    });
    if (!reset) {
      return res.status(400).json({ success: false, message: 'Password reset authorization is invalid or expired.' });
    }

    const User = passwordResetModels[role];
    const user = await User.findById(reset.userId);
    if (!user) {
      return res.status(400).json({ success: false, message: 'Password reset authorization is invalid or expired.' });
    }

    user.password = newPassword;
    await user.save();

    res.status(200).json({ success: true, message: 'Password reset successfully!' });
  } catch (error) {
    console.error('[AUTH] Password reset failed:', error.name, error.code || '');
    res.status(500).json({ success: false, message: 'Unable to reset the password.' });
  }
};

