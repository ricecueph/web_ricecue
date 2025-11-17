import React, { useState, useEffect } from 'react';
import { Eye, EyeOff, CheckCircle, XCircle, AlertCircle, X } from 'lucide-react';
import { signInWithEmailAndPassword } from "firebase/auth";
import { doc, getDoc, collection, setDoc } from "firebase/firestore";
import { auth, db } from '../firebaseauth/myfirebase';

interface LoginProps {
  onRegister: () => void;
  onForgotPassword: () => void;
}

interface Toast {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

const Login: React.FC<LoginProps> = ({ onRegister, onForgotPassword }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'super_admin'>('admin');
  const [showPassword, setShowPassword] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [detectedRole, setDetectedRole] = useState<'admin' | 'super_admin' | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);

  const handleForgotPassword = () => {
    onForgotPassword();
  };
  
  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, type, message }]);
    
    // Auto remove after 5 seconds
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
      const userCredential = await signInWithEmailAndPassword(auth, email, password);
      let user = userCredential.user;

      // Reload user to get the latest email verification status
      await user.reload();
      user = auth.currentUser!;

      const userDocRef = doc(db, "admins", user.uid);
      const userDoc = await getDoc(userDocRef);

      if (userDoc.exists()) {
        const userData = userDoc.data();
        const userRole = userData.role;
        
        // Strictly validate that the selected role matches the user's actual role
        if (userRole !== role) {
          // User selected wrong role - deny access
          const actualRoleDisplay = userRole === 'super_admin' ? 'Super Admin' : 'Admin';
          const selectedRoleDisplay = role === 'super_admin' ? 'Super Admin' : 'Admin';
          
          // Log failed login attempt
          try {
            const logsRef = collection(db, 'activityLogs');
            await setDoc(doc(logsRef), {
              userId: user.uid,
              userName: userData.fullName || `${userData.firstName || ''} ${userData.lastName || ''}`.trim(),
              email: userData.email || email,
              role: userRole,
              action: `Failed login attempt - Wrong role selected`,
              details: {
                actualRole: userRole,
                selectedRole: role,
                timestamp: new Date().toISOString()
              },
              timestamp: new Date(),
              status: 'error',
              createdAt: new Date().toISOString()
            });
          } catch (logError) {
            console.error('Error logging failed attempt:', logError);
          }
          
          showToast('error', `Access denied. Your account is registered as ${actualRoleDisplay}, but you selected ${selectedRoleDisplay}. Please select the correct role.`);
          await auth.signOut();
          setLoading(false);
          return;
        }
        
        // Role matches - allow login
        const roleDisplay = role === 'super_admin' ? 'Super Admin' : 'Admin';
        
        // Log successful login activity
        try {
          const logsRef = collection(db, 'activityLogs');
          await setDoc(doc(logsRef), {
            userId: user.uid,
            userName: userData.fullName || `${userData.firstName || ''} ${userData.lastName || ''}`.trim(),
            email: userData.email || email,
            role: userRole,
            action: `User logged in as ${roleDisplay}`,
            details: {
              loginTime: new Date().toISOString(),
              selectedRole: role
            },
            timestamp: new Date(),
            status: 'success',
            createdAt: new Date().toISOString()
          });
        } catch (logError) {
          console.error('Error logging activity:', logError);
          // Don't block login if logging fails
        }
        
        showToast('success', `Login successful! Welcome back, ${roleDisplay}`);
        
        // Let AuthWrapper handle navigation immediately
        setLoading(false);
        // AuthWrapper will handle the actual navigation based on the user's role
      } else {
        showToast('error', 'User data not found. Please contact support');
        await auth.signOut();
        setLoading(false);
      }
    } catch (err: any) {
      let message = 'An unknown error occurred';
      
      switch (err.code) {
        case "auth/user-not-found":
        case "auth/wrong-password":
        case "auth/invalid-credential":
          message = "Invalid email or password. Please try again";
          break;
        case "auth/invalid-email":
          message = "Please enter a valid email address";
          break;
        case "auth/too-many-requests":
          message = "Too many failed attempts. Please try again later";
          break;
        case "auth/user-disabled":
          message = "This account has been disabled. Please contact support";
          break;
        case "auth/network-request-failed":
          message = "Network error. Please check your connection";
          break;
        default:
          message = "Failed to log in. Please try again";
          break;
      }
      
      showToast('error', message);
      console.error("Error logging in:", err);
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
        <div className="relative flex items-center justify-center p-4 sm:p-6 lg:p-8 bg-gradient-to-br from-green-700 to-lime-600">
          <div className="z-10 w-full max-w-md bg-white/90 backdrop-blur-md rounded-2xl shadow-2xl p-6 sm:p-8">
            <div className="flex justify-center mb-4 sm:mb-6">
              <img
                src="/cao.jpg"
                alt="CAO Logo"
                className="w-12 h-12 sm:w-16 sm:h-16 object-cover rounded-full border-4 border-[#FDA800] shadow-lg"
              />
            </div>

            <h2 className="text-2xl sm:text-3xl font-bold text-center text-gray-800 mb-4 sm:mb-6">Login</h2>

            <div className="flex justify-center mb-6">
              <div className="flex items-center bg-gray-100 rounded-xl p-1 w-full sm:w-auto">
                {['admin', 'super_admin'].map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r as 'admin' | 'super_admin')}
                    className={`flex-1 sm:flex-initial px-4 sm:px-5 py-2 rounded-lg font-medium text-xs sm:text-sm transition-all duration-200 ${
                      role === r
                        ? 'bg-[#FDA800] text-white shadow'
                        : 'text-gray-700 hover:text-[#FDA800] hover:bg-white/70'
                    }`}
                    disabled={loading}
                  >
                    {r === 'admin' ? 'Admin' : 'Super Admin'}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
              <div>
                <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">Email</label>
                <input
                  type="email"
                  placeholder="Email Address"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                  required
                  disabled={loading}
                />
              </div>

              <div className="relative">
                <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">Password</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 sm:px-4 py-2 sm:py-3 pr-10 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                  autoComplete="current-password"
                  required
                  disabled={loading}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-8 sm:top-9 text-gray-400 hover:text-gray-600"
                  disabled={loading}
                >
                  {showPassword ? <EyeOff size={18} className="sm:w-5 sm:h-5" /> : <Eye size={18} className="sm:w-5 sm:h-5" />}
                </button>
              </div>

              <div className="text-right">
                <button
                  type="button"
                  onClick={handleForgotPassword} 
                  className="text-lime-600 hover:text-lime-800 text-xs sm:text-sm font-medium"
                  disabled={loading}
                >
                  Forgot Password?
                </button>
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
                    Logging in...
                  </span>
                ) : (
                  'Login'
                )}
              </button>
            </form>

            <div className="text-center mt-4 sm:mt-6">
              <p className="text-xs sm:text-sm text-gray-700">
                Don't have an account?{' '}
                <button
                  onClick={onRegister}
                  className="text-[#FDA800] hover:text-[#e69500] font-semibold underline"
                  disabled={loading}
                >
                  Register here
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

export default Login;
