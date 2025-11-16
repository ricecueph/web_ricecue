import React, { useState, useEffect } from 'react';
import { ArrowLeft, CheckCircle, XCircle, AlertCircle, X, Mail } from 'lucide-react';
import { sendPasswordResetEmail } from "firebase/auth";
import { auth } from '../firebaseauth/myfirebase';

interface ForgotPasswordProps {
  onBack: () => void;
}

interface Toast {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

const ForgotPassword: React.FC<ForgotPasswordProps> = ({ onBack }) => {
  const [email, setEmail] = useState('');
  const [scrolled, setScrolled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [emailSent, setEmailSent] = useState(false);

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, type, message }]);
    
    setTimeout(() => {
      setToasts(prev => prev.filter(toast => toast.id !== id));
    }, 5000);
  };

  const removeToast = (id: number) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  };

  useEffect(() => {
    const handleScroll = () => {
      if (window.innerWidth < 768) {
        setScrolled(window.scrollY > 20);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      await sendPasswordResetEmail(auth, email);
      setEmailSent(true);
      showToast('success', 'Password reset email sent! Please check your inbox');
      setEmail('');
      
      // Auto redirect after 3 seconds
      setTimeout(() => {
        onBack();
      }, 3000);
    } catch (err: any) {
      let message = 'An unknown error occurred';
      
      switch (err.code) {
        case "auth/user-not-found":
          message = "No account found with this email address";
          break;
        case "auth/invalid-email":
          message = "Please enter a valid email address";
          break;
        case "auth/too-many-requests":
          message = "Too many attempts. Please try again later";
          break;
        case "auth/network-request-failed":
          message = "Network error. Please check your connection";
          break;
        default:
          message = "Failed to send reset email. Please try again";
          break;
      }
      
      showToast('error', message);
      console.error("Error sending reset email:", err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-700 to-lime-600 overflow-x-hidden">
      {/* Toast Container */}
      <div className="fixed top-4 right-4 left-4 sm:left-auto sm:right-4 z-[60] flex flex-col gap-2 max-w-md">
        {toasts.map(toast => (
          <div
            key={toast.id}
            className={`flex items-start gap-3 p-4 rounded-lg shadow-lg border animate-slide-in ${
              toast.type === 'success'
                ? 'bg-green-50 border-green-200'
                : toast.type === 'error'
                ? 'bg-red-50 border-red-200'
                : 'bg-blue-50 border-blue-200'
            }`}
          >
            {toast.type === 'success' && (
              <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />
            )}
            {toast.type === 'error' && (
              <XCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
            )}
            {toast.type === 'info' && (
              <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            )}
            <p
              className={`flex-1 text-sm ${
                toast.type === 'success'
                  ? 'text-green-800'
                  : toast.type === 'error'
                  ? 'text-red-800'
                  : 'text-blue-800'
              }`}
            >
              {toast.message}
            </p>
            <button
              onClick={() => removeToast(toast.id)}
              className={`flex-shrink-0 ${
                toast.type === 'success'
                  ? 'text-green-600 hover:text-green-800'
                  : toast.type === 'error'
                  ? 'text-red-600 hover:text-red-800'
                  : 'text-blue-600 hover:text-blue-800'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 min-h-screen">
        {/* Left Panel */}
        <div className="bg-white flex flex-col justify-center items-center p-6 sm:p-10 lg:sticky lg:top-0 z-10">
          <img
            src="/ricecue_logo.png"
            alt="RiceCue Logo"
            className={`object-contain mb-3 sm:mb-4 transition-all duration-300 ease-in-out ${
              scrolled ? 'w-20 h-20 sm:w-28 sm:h-28' : 'w-32 h-32 sm:w-48 sm:h-48 lg:w-60 lg:h-60'
            }`}
          />
          <h1
            className={`font-extrabold text-[#fda800] mb-2 tracking-tight transition-all duration-300 ease-in-out text-center ${
              scrolled ? 'text-xl sm:text-2xl' : 'text-3xl sm:text-4xl lg:text-5xl'
            }`}
          >
            RiceCue
          </h1>
          <p
            className={`text-gray-600 text-center leading-relaxed transition-all duration-300 ease-in-out px-4 ${
              scrolled ? 'text-xs sm:text-sm max-w-xs' : 'text-sm sm:text-base lg:text-lg max-w-sm lg:max-w-md'
            }`}
          >
            Rice Leaf Disease Detection and Treatment Recommendation System
          </p>
        </div>

        {/* Right Panel */}
        <div className="relative flex items-center justify-center p-4 sm:p-6 lg:p-8 bg-gradient-to-br from-green-700 to-lime-600">
          <div className="z-10 w-full max-w-md bg-white/90 backdrop-blur-md rounded-2xl shadow-2xl p-6 sm:p-8">

            <div className="flex justify-center mb-4 sm:mb-6">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-gradient-to-br from-lime-400 to-green-600 rounded-full flex items-center justify-center shadow-lg">
                <Mail className="w-8 h-8 sm:w-10 sm:h-10 text-white" />
              </div>
            </div>

            <h2 className="text-2xl sm:text-3xl font-bold text-center text-gray-800 mb-2 sm:mb-3">
              Forgot Password?
            </h2>
            <p className="text-center text-gray-600 text-sm sm:text-base mb-6 sm:mb-8 px-2">
              No worries! Enter your email address and we'll send you a link to reset your password.
            </p>

            {emailSent ? (
              <div className="text-center py-6">
                <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <CheckCircle className="w-10 h-10 text-green-600" />
                </div>
                <h3 className="text-xl font-semibold text-gray-800 mb-2">Email Sent!</h3>
                <p className="text-gray-600 text-sm mb-4">
                  Check your inbox for password reset instructions.
                </p>
                <p className="text-xs text-gray-500">
                  Redirecting to login...
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-5">
                <div>
                  <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                    Email Address
                  </label>
                  <input
                    type="email"
                    placeholder="Enter your email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                    required
                    disabled={loading}
                  />
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 sm:py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] disabled:bg-gray-400 text-white font-bold text-base sm:text-lg shadow-md hover:shadow-xl transition-transform duration-200 disabled:cursor-not-allowed"
                  disabled={loading}
                >
                  {loading ? (
                    <span className="flex items-center justify-center gap-2">
                      <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                        <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                        <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                      </svg>
                      Sending...
                    </span>
                  ) : (
                    'Send Reset Link'
                  )}
                </button>
              </form>
            )}

            <div className="mt-4 pt-6 ">
              <p className="text-center text-xs sm:text-sm text-gray-600">
                Remember your password?{' '}
                <button
                  onClick={onBack}
                  className="text-[#FDA800] hover:text-[#e69500] font-semibold"
                  disabled={loading}
                >
                  Login here
                </button>
              </p>
            </div>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes slide-in {
          from {
            transform: translateX(100%);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
        .animate-slide-in {
          animation: slide-in 0.3s ease-out;
        }
      `}</style>
    </div>
  );
};

export default ForgotPassword;