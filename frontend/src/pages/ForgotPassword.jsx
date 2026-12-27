import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  requestPasswordResetOtp,
  resendPasswordResetOtp,
  resetPassword,
  verifyPasswordResetOtp
} from '../services/api';
import './Auth.css';

function ForgotPassword() {
  const [step, setStep] = useState('request');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('student');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);

  useEffect(() => {
    if (step !== 'verify' || resendSeconds <= 0) return undefined;
    const timer = setTimeout(() => setResendSeconds((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [step, resendSeconds]);

  const handleRequestOtp = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await requestPasswordResetOtp({ email, role });
      setStep('verify');
      setResendSeconds(60);
      setMessage('If an account matches those details, a password reset code will be sent to its email address.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to request a password reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError('');
    setMessage('');
    setLoading(true);
    try {
      await resendPasswordResetOtp({ email, role });
      setResendSeconds(60);
      setMessage('If an account matches those details, a password reset code will be sent to its email address.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to resend the code.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');
    setLoading(true);
    try {
      const response = await verifyPasswordResetOtp({ email, role, otp });
      setResetToken(response.data.resetToken);
      setStep('reset');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to verify the code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (event) => {
    event.preventDefault();
    setError('');
    setMessage('');

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (newPassword.length < 6 || newPassword.length > 128) {
      setError('Password must be between 6 and 128 characters.');
      return;
    }

    setLoading(true);
    try {
      await resetPassword({ email, role, resetToken, newPassword });
      setResetToken('');
      setStep('success');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Unable to reset the password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-container">
      <div className="auth-card">
        <div className="auth-header">
          <span className="auth-icon">🔐</span>
          <h1>{step === 'request' ? 'Forgot Password' : step === 'verify' ? 'Verify Code' : step === 'reset' ? 'Reset Password' : 'Password Reset'}</h1>
          <p>
            {step === 'request' && 'Enter your registered email to receive a reset code'}
            {step === 'verify' && 'Enter the 6-digit code sent to your email'}
            {step === 'reset' && 'Choose a new password for your account'}
            {step === 'success' && 'Your password has been updated'}
          </p>
        </div>

        {error && <div className="error-message">{error}</div>}
        {message && <div className="success-message">{message}</div>}
        {step === 'success' && <div className="success-message">Password reset successfully!</div>}

        {step === 'request' && (
          <form onSubmit={handleRequestOtp}>
            <div className="form-group">
              <label htmlFor="reset-email">Registered Email</label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="Enter your registered email"
                autoComplete="email"
                maxLength={254}
                required
              />
            </div>
            <div className="form-group">
              <label htmlFor="reset-role">Role</label>
              <select id="reset-role" value={role} onChange={(event) => setRole(event.target.value)} required>
                <option value="student">Student</option>
                <option value="guide">Guide</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
              {loading ? 'Sending...' : 'Send OTP'}
            </button>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleVerifyOtp}>
            <div className="form-group">
              <label htmlFor="reset-otp">6-digit OTP</label>
              <input
                id="reset-otp"
                type="text"
                value={otp}
                onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="Enter the code from your email"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="\d{6}"
                maxLength={6}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-block" disabled={loading || otp.length !== 6}>
              {loading ? 'Verifying...' : 'Verify OTP'}
            </button>
            <div style={{ textAlign: 'center', marginTop: '16px' }}>
              {resendSeconds > 0 ? (
                <span>Resend available in {resendSeconds}s</span>
              ) : (
                <button type="button" className="back-link" onClick={handleResendOtp} disabled={loading}>
                  {loading ? 'Sending...' : 'Resend OTP'}
                </button>
              )}
            </div>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleResetPassword}>
            <div className="form-group">
              <label htmlFor="new-password">New Password</label>
              <div className="password-input-wrapper">
                <input
                  id="new-password"
                  type={showPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="Enter new password (6-128 characters)"
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  required
                />
                <button type="button" className="password-toggle" onClick={() => setShowPassword(!showPassword)} tabIndex="-1">
                  {showPassword ? '👁️' : '👁️‍🗨️'}
                </button>
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="confirm-password">Confirm Password</label>
              <div className="password-input-wrapper">
                <input
                  id="confirm-password"
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Confirm your new password"
                  autoComplete="new-password"
                  minLength={6}
                  maxLength={128}
                  required
                />
                <button type="button" className="password-toggle" onClick={() => setShowConfirmPassword(!showConfirmPassword)} tabIndex="-1">
                  {showConfirmPassword ? '👁️' : '👁️‍🗨️'}
                </button>
              </div>
            </div>
            <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
              {loading ? 'Resetting...' : 'Reset Password'}
            </button>
          </form>
        )}

        <div className="auth-footer">
          <Link to="/login" className="back-link">{step === 'success' ? 'Back to Login' : '← Back to Login'}</Link>
        </div>
      </div>
    </div>
  );
}

export default ForgotPassword;
