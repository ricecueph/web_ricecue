import React, { useState, useEffect } from 'react';
import { sendPasswordResetEmail } from 'firebase/auth';
import { auth } from '../firebaseauth/myfirebase';

interface ForgotPasswordProps {
  onBack: () => void;
}

type Step = 'email' | 'success';

const ForgotPassword: React.FC<ForgotPasswordProps> = ({ onBack }) => {
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSendResetEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      await sendPasswordResetEmail(auth, email);
      setStep('success');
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



  const renderSuccessStep = () => (
    <div className="text-center">
      <div className="mx-auto w-16 h-16 bg-green-500 rounded-full flex items-center justify-center mb-4">
        <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
        </svg>
      </div>
      <h2 className="text-3xl font-bold text-gray-800 mb-2">Check Your Email</h2>
      <p className="text-gray-600 text-sm mb-6">
        We've sent a password reset link to<br />
        <span className="font-semibold text-gray-800">{email}</span>
        <br /><br />
        Click the link in the email to reset your password.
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
              src="/cao.png"
              alt="CAO Logo"
              className="object-contain w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 lg:w-60 lg:h-60 lg:mb-4 flex-shrink-0"
            />
            <div className="flex flex-col items-start lg:items-center">
              <h1 className="font-extrabold text-[#fda800] mb-1 lg:mb-2 tracking-tight text-left lg:text-center text-xl sm:text-2xl md:text-3xl lg:text-5xl">
                FITS Tayabas
              </h1>
              <p className="text-gray-600 text-left lg:text-center leading-relaxed text-[10px] sm:text-xs md:text-sm lg:text-lg max-w-[200px] sm:max-w-xs lg:max-w-md">
                City Agriculture Office
              </p>
            </div>
          </div>
        </div>

        {/* Right Panel */}
        <div className="relative flex items-center justify-center p-8 bg-gradient-to-br from-green-700 to-lime-600">
          <div className="z-10 w-full max-w-md bg-white/90 backdrop-blur-md rounded-2xl shadow-2xl p-8">
            <div className="flex justify-center mb-6">
              <img
                src="/ricecue_logo.png"
                alt="RiceCue Logo"
                className="w-16 h-16 object-contain rounded-lg"
              />
            </div>

            {/* Error message */}
            {error && (
              <div className="mb-4 p-3 bg-red-100 border border-red-400 text-red-700 rounded-xl">
                {error}
              </div>
            )}

            {/* Render current step */}
            {step === 'email' && renderEmailStep()}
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