const express = require('express');
const router = express.Router();
const { rateLimit } = require('express-rate-limit');
const {
  registerStudent,
  registerGuide,
  registerAdmin,
  login,
  getMe,
  requestPasswordResetOtp,
  resendPasswordResetOtp,
  verifyPasswordResetOtp,
  completePasswordReset
} = require('../controllers/authController');
const { protect } = require('../middleware/auth');

const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many password reset requests. Please try again later.' }
});
const passwordResetVerificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { success: false, message: 'Too many verification attempts. Please try again later.' }
});

router.post('/register/student', registerStudent);
router.post('/register/guide', registerGuide);
router.post('/register/admin', registerAdmin);
router.post('/login', login);
router.post('/forgot-password/request', passwordResetRequestLimiter, requestPasswordResetOtp);
router.post('/forgot-password/resend', passwordResetRequestLimiter, resendPasswordResetOtp);
router.post('/forgot-password/verify', passwordResetVerificationLimiter, verifyPasswordResetOtp);
router.post('/forgot-password/reset', completePasswordReset);
router.get('/me', protect, getMe);

module.exports = router;

