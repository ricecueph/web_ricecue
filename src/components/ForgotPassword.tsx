import React, { useState, useEffect, useRef } from 'react';
import { ArrowLeft, Mail, RefreshCw, Eye, EyeOff } from 'lucide-react';
import { sendPasswordResetEmail, confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth } from '../firebaseauth/myfirebase';

interface ForgotPasswordProps {
  onBack: () => void;
}

type Step = 'email' | 'code' | 'newPassword' | 'success';

const ForgotPassword: React.FC<ForgotPasswordProps> = ({ onBack }) => {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [oobCode, setOobCode] = useState(''); // Firebase OOB (Out of Band) code from email
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(60);
  const [canResend, setCanResend] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      if (window.innerWidth < 768) {
        setScrolled(window.scrollY > 20);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    let timer: NodeJS.Timeout;
    if (countdown > 0 && !canResend && step === 'code') {
      timer = setTimeout(() => setCountdown(countdown - 1), 1000);
    } else if (countdown === 0) {
      setCanResend(true);
    }
    return () => clearTimeout(timer);
  }, [countdown, canResend, step]);

  const handleSendResetEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await sendPasswordResetEmail(auth, email, {
        url: `${window.location.origin}/reset-password`,
        handleCodeInApp: false,
      });
      
      setStep('code');
      setCountdown(60);
      setCanResend(false);
    } catch (error: any) {
      let errorMessage = 'Failed to send reset email';
      
      switch (error.code) {
        case 'auth/user-not-found':
          errorMessage = 'No account found with this email address';
          break;
        case 'auth/invalid-email':
          errorMessage = 'Please enter a valid email address';
          break;
        case 'auth/too-many-requests':
          errorMessage = 'Too many requests. Please try again later';
          break;
        default:
          errorMessage = error.message || 'Failed to send reset email';
      }
      
      setError(errorMessage);
      console.error('Error sending reset email:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // Verify the OOB code is valid
      await verifyPasswordResetCode(auth, oobCode);
      setStep('newPassword');
    } catch (error: any) {
      let errorMessage = 'Invalid or expired reset code';
      
      switch (error.code) {
        case 'auth/invalid-action-code':
          errorMessage = 'Invalid reset code. Please request a new one';
          break;
        case 'auth/expired-action-code':
          errorMessage = 'Reset code has expired. Please request a new one';
          break;
        default:
          errorMessage = error.message || 'Invalid or expired reset code';
      }
      
      setError(errorMessage);
      console.error('Error verifying code:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long');
      return;
    }

    setLoading(true);

    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setStep('success');
    } catch (error: any) {
      let errorMessage = 'Failed to reset password';
      
      switch (error.code) {
        case 'auth/invalid-action-code':
          errorMessage = 'Invalid reset code. Please start over';
          break;
        case 'auth/expired-action-code':
          errorMessage = 'Reset code has expired. Please start over';
          break;
        case 'auth/weak-password':
          errorMessage = 'Password is too weak. Please choose a stronger password';
          break;
        default:
          errorMessage = error.message || 'Failed to reset password';
      }
      
      setError(errorMessage);
      console.error('Error resetting password:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleResendEmail = async () => {
    setError(null);
    setLoading(true);

    try {
      await sendPasswordResetEmail(auth, email, {
        url: `${window.location.origin}/reset-password`,
        handleCodeInApp: false,
      });
      
      setCountdown(60);
      setCanResend(false);
    } catch (error: any) {
      setError('Failed to resend reset email');
      console.error('Error resending email:', error);
    } finally {
      setLoading(false);
    }
  };

  const renderEmailStep = () => (
    <>
      <h2 className="text-3xl font-bold text-center text-gray-800 mb-2">Reset Password</h2>
      <p className="text-gray-600 text-center mb-6 text-sm">
        Enter your email address and we'll send you a reset link
      </p>

      <form onSubmit={handleSendResetEmail} className="space-y-5">
        <div>
          <label className="block text-gray-700 font-medium mb-1 text-sm">Email Address</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none"
            placeholder="Enter your email address"
            required
            disabled={loading}
          />
        </div>

        <button
          type="submit"
          className="w-full py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] disabled:bg-gray-400 text-white font-bold text-lg shadow-md hover:shadow-xl transition-all duration-200 disabled:cursor-not-allowed"
          disabled={loading}
        >
          {loading ? (
            <div className="flex items-center justify-center">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
              Sending...
            </div>
          ) : (
            'Send Reset Link'
          )}
        </button>

        <div className="text-center">
          <button
            type="button"
            onClick={onBack}
            className="text-gray-600 hover:text-gray-800 text-sm font-medium transition-colors duration-200"
            disabled={loading}
          >
            Back to Login
          </button>
        </div>
      </form>
    </>
  );

  const renderCodeStep = () => (
    <>
      <div className="text-center mb-6">
        {/* <div className="mx-auto w-16 h-16 bg-[#FDA800] rounded-full flex items-center justify-center mb-4">
          <Mail className="w-8 h-8 text-white" />
        </div> */}
        <h2 className="text-3xl font-bold text-gray-800 mb-2">Check Your Email</h2>
        <p className="text-gray-600 text-sm">
          We've sent a reset link to<br />
          <span className="font-semibold text-gray-800">{email}</span>
        </p>
      </div>

      <div className="space-y-4">
        {/* <div className="bg-gray-50 rounded-xl p-4">
          <h3 className="font-semibold text-gray-800 mb-2 text-sm">Instructions:</h3>
          <ol className="text-sm text-gray-600 space-y-1">
            <li>1. Check your email inbox</li>
            <li>2. Click the reset link in the email</li>
            <li>3. Copy the reset code from the email</li>
            <li>4. Paste it below and continue</li>
          </ol>
        </div> */}

        <form onSubmit={handleVerifyCode} className="space-y-4">
          <div>
            <label className="block text-gray-700 font-medium mb-1 text-sm">Reset Code</label>
            <input
              type="text"
              value={oobCode}
              onChange={(e) => setOobCode(e.target.value)}
              className="w-full px-4 py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none"
              placeholder="Enter reset code from email"
              required
              disabled={loading}
            />
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] disabled:bg-gray-400 text-white font-bold text-lg shadow-md hover:shadow-xl transition-all duration-200 disabled:cursor-not-allowed"
            disabled={loading || !oobCode.trim()}
          >
            {loading ? (
              <div className="flex items-center justify-center">
                <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
                Verifying...
              </div>
            ) : (
              'Verify Code'
            )}
          </button>
        </form>

        <div className="text-center">
          {canResend ? (
            <button
              type="button"
              onClick={handleResendEmail}
              className="flex items-center justify-center mx-auto text-[#FDA800] hover:text-[#e69500] text-sm font-medium transition-colors duration-200 disabled:text-gray-400"
              disabled={loading}
            >
              <RefreshCw size={16} className="mr-1" />
              {loading ? 'Resending...' : 'Resend Email'}
            </button>
          ) : (
            <p className="text-gray-500 text-sm">
              Resend email in <span className="font-semibold text-gray-700">{countdown}s</span>
            </p>
          )}
        </div>
      </div>
    </>
  );

  const renderNewPasswordStep = () => (
    <>
      <h2 className="text-3xl font-bold text-center text-gray-800 mb-2">Set New Password</h2>
      <p className="text-gray-600 text-center mb-6 text-sm">
        Enter your new password below
      </p>

      <form onSubmit={handleResetPassword} className="space-y-5">
        <div className="relative">
          <label className="block text-gray-700 font-medium mb-1 text-sm">New Password</label>
          <input
            type={showPassword ? 'text' : 'password'}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="w-full px-4 py-3 pr-10 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none"
            placeholder="Enter new password"
            required
            disabled={loading}
            minLength={6}
          />
          <button
            type="button"
            onClick={() => setShowPassword(!showPassword)}
            className="absolute right-3 top-9 text-gray-400 hover:text-gray-600"
            disabled={loading}
          >
            {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>

        <div className="relative">
          <label className="block text-gray-700 font-medium mb-1 text-sm">Confirm New Password</label>
          <input
            type={showConfirmPassword ? 'text' : 'password'}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full px-4 py-3 pr-10 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none"
            placeholder="Confirm new password"
            required
            disabled={loading}
            minLength={6}
          />
          <button
            type="button"
            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
            className="absolute right-3 top-9 text-gray-400 hover:text-gray-600"
            disabled={loading}
          >
            {showConfirmPassword ? <EyeOff size={20} /> : <Eye size={20} />}
          </button>
        </div>

        <button
          type="submit"
          className="w-full py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] disabled:bg-gray-400 text-white font-bold text-lg shadow-md hover:shadow-xl transition-all duration-200 disabled:cursor-not-allowed"
          disabled={loading}
        >
          {loading ? (
            <div className="flex items-center justify-center">
              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white mr-2"></div>
              Updating...
            </div>
          ) : (
            'Update Password'
          )}
        </button>
      </form>
    </>
  );

  const renderSuccessStep = () => (
    <div className="text-center">
      <div className="mx-auto w-16 h-16 bg-green-500 rounded-full flex items-center justify-center mb-4">
        <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h2 className="text-3xl font-bold text-gray-800 mb-2">Password Reset Successfully</h2>
      <p className="text-gray-600 text-sm mb-6">
        Your password has been updated. You can now log in with your new password.
      </p>
    </div>
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-700 to-lime-600 overflow-x-hidden">
      <div className="grid lg:grid-cols-2 min-h-screen">
        {/* Left Panel */}
        <div className="bg-white flex justify-center items-center py-6 px-4 sm:py-8 sm:px-6 lg:p-10 lg:sticky lg:top-0 lg:h-screen z-10">
          <div className="flex flex-row lg:flex-col items-center gap-3 sm:gap-4 lg:gap-0">
            <img
              src="/ricecue_logo.png"
              alt="RiceCue Logo"
              className="object-contain w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 lg:w-60 lg:h-60 lg:mb-4 flex-shrink-0"
            />
            <div className="flex flex-col items-start lg:items-center">
              <h1 className="font-extrabold text-[#fda800] mb-1 lg:mb-2 tracking-tight text-left lg:text-center text-xl sm:text-2xl md:text-3xl lg:text-5xl">
                RiceCue
              </h1>
              <p className="text-gray-600 text-left lg:text-center leading-relaxed text-[10px] sm:text-xs md:text-sm lg:text-lg max-w-[200px] sm:max-w-xs lg:max-w-md">
                Rice Leaf Disease Detection and Treatment Recommendation System
              </p>
            </div>
          </div>
        </div>

        {/* Right Panel */}
        <div className="relative flex items-center justify-center p-8 bg-gradient-to-br from-green-700 to-lime-600">
          <div className="z-10 w-full max-w-md bg-white/90 backdrop-blur-md rounded-2xl shadow-2xl p-8">
            <div className="flex justify-center mb-6">
              <img
                src="/cao.jpg"
                alt="CAO Logo"
                className="w-16 h-16 object-cover rounded-full border-4 border-[#FDA800] shadow-lg"
              />
            </div>

            {/* Back button (only show if not on success step) */}
            {/* {step !== 'success' && (
              <button
                onClick={onBack}
                className="flex items-center text-gray-600 hover:text-gray-800 mb-4 transition-colors duration-200"
                disabled={loading}
              >
                <ArrowLeft size={20} className="mr-2" />
                <span className="text-sm font-medium">Back to Login</span>
              </button>
            )} */}

            {/* Error message */}
            {error && (
              <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded-xl">
                {error}
              </div>
            )}

            {/* Render current step */}
            {step === 'email' && renderEmailStep()}
            {step === 'code' && renderCodeStep()}
            {step === 'newPassword' && renderNewPasswordStep()}
            {step === 'success' && renderSuccessStep()}

            {/* Back to Login button - only show at bottom for success step */}
            {step === 'success' && (
              <div className="mt-6">
                <button
                  onClick={onBack}
                  className="w-full py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] text-white font-bold text-lg shadow-md hover:shadow-xl transition-all duration-200"
                >
                  Back to Login
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ForgotPassword;