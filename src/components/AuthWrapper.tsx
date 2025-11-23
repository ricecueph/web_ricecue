import React, { useState, useEffect } from 'react';
import { onAuthStateChanged, User, setPersistence, browserSessionPersistence } from 'firebase/auth';
import { doc, getDoc, onSnapshot, Firestore, updateDoc } from 'firebase/firestore';
import { auth } from '../firebaseauth/myfirebase';
import Login from './Login';
import Register from './Register';
import ForgotPassword from './ForgotPassword';
import AdminApp from './AdminApp';
import SuperAdminApp from './SuperAdminApp';

interface AuthWrapperProps {
  db: Firestore;
}

const AuthWrapper: React.FC<AuthWrapperProps> = ({ db }) => {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<string | null>(null);
  const [accountStatus, setAccountStatus] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showRegisterView, setShowRegisterView] = useState(false);
  const [showForgotPasswordView, setShowForgotPasswordView] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>('');

  // Initialize auth and handle navigation-based session expiry
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        await setPersistence(auth, browserSessionPersistence);
      } catch (error) {
        console.error("Error setting auth persistence:", error);
      }
    };

    initializeAuth();

    // Detect duplicate tabs using localStorage
    const checkDuplicateTab = () => {
      const activeSession = sessionStorage.getItem('activeSession');
      const tabId = sessionStorage.getItem('tabId');
      
      // If we have an active session and tabId, check if this is a duplicate
      if (activeSession === 'true' && tabId) {
        // Check if this tab ID is already registered in localStorage
        const registeredTabId = localStorage.getItem('activeTabId');
        
        if (registeredTabId && registeredTabId !== tabId) {
          // Another tab is already active - this is a duplicate
          if (auth.currentUser) {
            auth.signOut().then(() => {
              setStatusMessage('Session expired. Please log in again.');
            });
            sessionStorage.clear();
            return true;
          }
        } else if (!registeredTabId) {
          // Register this tab as the active one
          localStorage.setItem('activeTabId', tabId);
        }
      }
      return false;
    };

    // Run duplicate check
    if (checkDuplicateTab()) {
      return;
    }

    // Generate unique tab ID if not exists
    let tabId = sessionStorage.getItem('tabId');
    if (!tabId) {
      tabId = `tab_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      sessionStorage.setItem('tabId', tabId);
    }

    // Handle page show event (fires on back/forward navigation from bfcache)
    const handlePageShow = async (event: PageTransitionEvent) => {
      // Check if page was restored from bfcache (back/forward navigation)
      if (event.persisted) {
        // Page was loaded from cache - this is back/forward navigation
        if (auth.currentUser) {
          await auth.signOut();
          setStatusMessage('Session expired. Please log in again.');
          window.location.reload(); // Force a full reload to show login screen
        }
        return;
      }

      // Check navigation type on initial page load
      const navEntries = performance.getEntriesByType('navigation');
      if (navEntries.length > 0) {
        const navEntry = navEntries[0] as PerformanceNavigationTiming;
        
        // If back/forward navigation, expire session immediately
        if (navEntry.type === 'back_forward' && auth.currentUser) {
          await auth.signOut();
          setStatusMessage('Session expired. Please log in again.');
          window.location.reload();
          return;
        }
        
        // If reload (refresh), clear any stale flags and allow session to continue
        if (navEntry.type === 'reload') {
          sessionStorage.removeItem('hasNavigatedAway');
        }
      }
    };

    // Handle page unload - mark session for expiry and clear active tab
    const handleBeforeUnload = () => {
      if (auth.currentUser) {
        sessionStorage.setItem('hasNavigatedAway', 'true');
        
        // Clear active tab ID from localStorage when closing/navigating away
        const tabId = sessionStorage.getItem('tabId');
        const activeTabId = localStorage.getItem('activeTabId');
        if (tabId && tabId === activeTabId) {
          localStorage.removeItem('activeTabId');
        }
      }
    };

    // Check for duplicate tabs when tab becomes visible
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && auth.currentUser) {
        const tabId = sessionStorage.getItem('tabId');
        const activeTabId = localStorage.getItem('activeTabId');
        
        // If there's a different active tab, this is a duplicate
        if (activeTabId && tabId && activeTabId !== tabId) {
          auth.signOut().then(() => {
            setStatusMessage('Session expired. Please log in again.');
            window.location.reload();
          });
        }
      }
    };

    // Trigger initial check
    handlePageShow({ persisted: false } as PageTransitionEvent);

    window.addEventListener('pageshow', handlePageShow);
    window.addEventListener('beforeunload', handleBeforeUnload);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('pageshow', handlePageShow);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setLoading(true);
      
      if (user) {
        // Mark this as an active session
        sessionStorage.setItem('activeSession', 'true');
        try {
          // Force reload user to get the latest email verification status from server
          await user.reload();
          // Get the refreshed user object
          const refreshedUser = auth.currentUser;
          if (!refreshedUser) {
            setLoading(false);
            return;
          }
          
          const userDocRef = doc(db, "admins", refreshedUser.uid);
          const userDoc = await getDoc(userDocRef);
          
          if (userDoc.exists()) {
            const userData = userDoc.data();
            const status = userData.accountStatus || userData.status || 'Pending';
            
            // Update emailVerified status in Firestore if email is verified
            if (refreshedUser.emailVerified && !userData.emailVerified) {
              try {
                await updateDoc(userDocRef, {
                  emailVerified: true
                });
                console.log('Email verification status updated for user:', refreshedUser.uid);
              } catch (updateError) {
                console.error('Error updating email verification status:', updateError);
              }
            }
            
            setAccountStatus(status);
            
            // Handle account status and email verification
            if (status === 'Rejected') {
              await auth.signOut();
              setStatusMessage('Your account has been rejected. Please contact the super administrator for more information.');
              setAuthUser(null);
              setUserRole(null);
              setAccountStatus(null);
            } else if (status === 'Active') {
              // Allow Active accounts to log in regardless of email verification status
              // This ensures existing accounts (like super admins) can still access the system
              setAuthUser(refreshedUser);
              setUserRole(userData.role);
            } else if (status === 'Pending') {
              // For Pending accounts, require email verification first
              if (!refreshedUser.emailVerified) {
                await auth.signOut();
                setStatusMessage('Please verify your email address before logging in. Check your inbox for the verification link.');
                setAuthUser(null);
                setUserRole(null);
                setAccountStatus(null);
              } else {
                // Email is verified but account is still pending super admin approval
                await auth.signOut();
                setStatusMessage('Your email has been verified. Please wait for a Super Admin to approve your account before you can log in.');
                setAuthUser(null);
                setUserRole(null);
                setAccountStatus(null);
              }
            } else {
              await auth.signOut();
              setStatusMessage('Your account status is under review. Please contact the super administrator.');
              setAuthUser(null);
              setUserRole(null);
              setAccountStatus(null);
            }
          } else {
            await auth.signOut();
            setStatusMessage('User profile not found. Please contact the administrator.');
            setAuthUser(null);
            setUserRole(null);
            setAccountStatus(null);
          }
        } catch (error) {
          console.error("Error fetching user data:", error);
          await auth.signOut();
          setAuthUser(null);
          setUserRole(null);
          setAccountStatus(null);
        }
      } else {
        setAuthUser(null);
        setUserRole(null);
        setAccountStatus(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [db]);

  // Real-time status monitoring - kicks out users immediately when status changes
  useEffect(() => {
    if (!authUser || !authUser.uid) return;

    const userDocRef = doc(db, "admins", authUser.uid);
    
    const unsubscribe = onSnapshot(userDocRef, async (docSnapshot) => {
      if (docSnapshot.exists()) {
        const userData = docSnapshot.data();
        const currentStatus = userData.accountStatus || userData.status || 'Pending';
        
        // If status changed to non-Active, immediately log out
        if (currentStatus !== 'Active') {
          await auth.signOut();
          if (currentStatus === 'Rejected') {
            setStatusMessage('Your account has been rejected by an administrator. You have been logged out.');
          } else if (currentStatus === 'Pending') {
            setStatusMessage('Your account status has been changed to pending. You have been logged out.');
          } else {
            setStatusMessage('Your account access has been revoked. You have been logged out.');
          }
          setAuthUser(null);
          setUserRole(null);
          setAccountStatus(null);
        }
      } else {
        // Document deleted - log out user
        await auth.signOut();
        setStatusMessage('Your account has been removed. Please contact the administrator.');
        setAuthUser(null);
        setUserRole(null);
        setAccountStatus(null);
      }
    }, (error) => {
      console.error('Error monitoring account status:', error);
    });

    return () => unsubscribe();
  }, [authUser, db]);

  const handleLogout = async () => {
    try {
      const tabId = sessionStorage.getItem('tabId');
      const activeTabId = localStorage.getItem('activeTabId');
      
      // Clear localStorage if this is the active tab
      if (tabId && tabId === activeTabId) {
        localStorage.removeItem('activeTabId');
      }
      
      await auth.signOut();
      sessionStorage.clear();
      setStatusMessage('');
    } catch (error) {
      console.error("Error signing out:", error);
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-white z-50">
        <div className="relative flex items-center justify-center">
          <img
            src="/RiceCue_GIF.gif"
            alt="App Logo"
            className="w-32 h-32 object-contain" // increased size from w-20/h-20
          />
        </div>
      </div>
    );
  }
  

  if (!authUser && showRegisterView) {
    return <Register onBack={() => setShowRegisterView(false)} />;
  }

  if (!authUser && showForgotPasswordView) {
    return <ForgotPassword onBack={() => setShowForgotPasswordView(false)} />;
  }

  if (!authUser) {
    return (
      <div>
        <Login 
          onRegister={() => setShowRegisterView(true)}
          onForgotPassword={() => setShowForgotPasswordView(true)}
        />
        {statusMessage && (
          <div className="fixed bottom-0 left-0 right-0 bg-orange-500 text-white p-4 text-center z-50 shadow-lg">
            <div className="max-w-2xl mx-auto">
              <p className="font-semibold">{statusMessage}</p>
            </div>
          </div>
        )}
      </div>
    );
  }

  if (authUser && userRole && accountStatus === 'Active') {
    if (userRole === 'super_admin') {
      return <SuperAdminApp user={authUser} onLogout={handleLogout} db={db} />;
    } else {
      return <AdminApp user={authUser} onLogout={handleLogout} db={db} />;
    }
  }

  if (authUser && !userRole) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-white z-50">
        <div className="text-center max-w-md mx-4">
          <div className="bg-red-50 border border-red-200 rounded-lg p-6">
            <p className="text-red-700 mb-4 font-semibold">Access Denied</p>
            <p className="text-gray-600 mb-4">User role not found or account status is not active.</p>
            <button 
              onClick={handleLogout}
              className="px-6 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return null;
};

export default AuthWrapper;