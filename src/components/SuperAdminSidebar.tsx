import React, { useState, useEffect, useCallback } from 'react';
import { 
  BarChart3, 
  Users, 
  Eye, 
  TrendingUp, 
  Bell, 
  UserCog, 
  User, 
  Map,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { Firestore, doc, getDoc, collection, getDocs, collectionGroup, query } from 'firebase/firestore';

interface SuperAdminSidebarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  onLogout: () => void;
  user: any;
  db: Firestore;
  onSidebarToggle?: (isCollapsed: boolean) => void;
}

const SuperAdminSidebar: React.FC<SuperAdminSidebarProps> = ({ 
  activeTab, 
  setActiveTab, 
  onLogout, 
  user,
  db,
  onSidebarToggle 
}) => {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [userData, setUserData] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [newCounts, setNewCounts] = useState({
    farmers: 0,
    monitoring: 0,
    admins: 0
  });

  const menuItems = [
    { id: 'overview', label: 'Overview', icon: BarChart3 },
    { id: 'admins', label: 'Admins', icon: UserCog },
    { id: 'farmers', label: 'Farmers', icon: Users },
    { id: 'monitoring', label: 'Monitoring', icon: Eye },
    { id: 'reports', label: 'Reports', icon: TrendingUp },
    { id: 'map', label: 'Map', icon: Map },
    { id: 'announcement', label: 'Announcement', icon: Bell },
  ];

  // Get last viewed timestamps from Firestore
  const getLastViewed = useCallback(async (section: string): Promise<Date> => {
    if (!db || !user?.uid) return new Date(0);
    
    try {
      const userDocRef = doc(db, 'admins', user.uid);
      const userDoc = await getDoc(userDocRef);
      
      if (userDoc.exists()) {
        const data = userDoc.data();
        const lastViewed = data[`lastViewed_${section}`];
        
        if (lastViewed?.toDate) {
          return lastViewed.toDate();
        } else if (lastViewed) {
          return new Date(lastViewed);
        }
      }
    } catch (error) {
      console.error('Error fetching last viewed timestamp:', error);
    }
    
    return new Date(0); // Return epoch if never viewed
  }, [db, user]);

  // Fetch new counts for notifications
  const fetchNewCounts = useCallback(async () => {
    if (!db) return;

    try {
      // Get last viewed timestamps from Firestore
      const lastViewedFarmers = await getLastViewed('farmers');
      const lastViewedMonitoring = await getLastViewed('monitoring');
      const lastViewedAdmins = await getLastViewed('admins');

      // Count new farmers (only those created after last view)
      const usersSnapshot = await getDocs(collection(db, 'users'));
      const newFarmers = usersSnapshot.docs.filter(doc => {
        const data = doc.data();
        
        // Only show items created after last view
        let createdDate = null;
        if (data.registrationCompletedDate?.toDate) {
          createdDate = data.registrationCompletedDate.toDate();
        } else if (data.createdAt?.toDate) {
          createdDate = data.createdAt.toDate();
        }
        
        return createdDate && createdDate > lastViewedFarmers;
      }).length;

      // Count new monitoring cases (only those created after last view, excluding healthy)
      const scansQuery = query(collectionGroup(db, 'scans'));
      const scansSnapshot = await getDocs(scansQuery);
      const newMonitoring = scansSnapshot.docs.filter(doc => {
        const data = doc.data();
        
        // Exclude healthy scans
        const diseaseName = (data.diseaseName || '').toLowerCase();
        if (diseaseName === 'healthy' || diseaseName.includes('healthy')) {
          return false;
        }
        
        // Only show items created after last view
        let scanDate = null;
        if (data.datescanned?.toMillis) {
          scanDate = new Date(data.datescanned.toMillis());
        } else if (data.dateScanned) {
          scanDate = new Date(data.dateScanned);
        }
        
        return scanDate && scanDate > lastViewedMonitoring;
      }).length;

      // Count new admins (only those created after last view)
      const adminsSnapshot = await getDocs(collection(db, 'admins'));
      const newAdmins = adminsSnapshot.docs.filter(doc => {
        const data = doc.data();
        
        // Only show items created after last view
        let createdDate = null;
        if (data.createdAt?.toDate) {
          createdDate = data.createdAt.toDate();
        }
        
        return createdDate && createdDate > lastViewedAdmins;
      }).length;

      setNewCounts({
        farmers: newFarmers,
        monitoring: newMonitoring,
        admins: newAdmins
      });
    } catch (error) {
      console.error('Error fetching new counts:', error);
    }
  }, [db, getLastViewed]);

  // Update last viewed timestamp in Firestore when tab changes
  useEffect(() => {
    const updateLastViewed = async () => {
      if ((activeTab === 'farmers' || activeTab === 'monitoring' || activeTab === 'admins') && db && user?.uid) {
        try {
          const { updateDoc, serverTimestamp } = await import('firebase/firestore');
          const userDocRef = doc(db, 'admins', user.uid);
          await updateDoc(userDocRef, {
            [`lastViewed_${activeTab}`]: serverTimestamp()
          });
          
          // Refresh counts after marking as viewed
          setTimeout(() => {
            fetchNewCounts();
          }, 100);
        } catch (error) {
          console.error('Error updating last viewed timestamp:', error);
        }
      }
    };
    
    updateLastViewed();
  }, [activeTab, db, user, fetchNewCounts]);

  useEffect(() => {
    fetchNewCounts();
    // Refresh counts every 5 minutes
    const interval = setInterval(fetchNewCounts, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [fetchNewCounts]);

  // Fetch user data from Firestore
  useEffect(() => {
    const fetchUserData = async () => {
      // Firebase Auth User object has 'uid' property
      const userId = user?.uid;
      
      console.log('SuperAdminSidebar - User object:', user);
      console.log('SuperAdminSidebar - User UID:', userId);
      
      if (!userId) {
        console.log('SuperAdminSidebar - No user ID found');
        setLoading(false);
        return;
      }

      if (!db) {
        console.log('SuperAdminSidebar - Database not initialized');
        setLoading(false);
        return;
      }

      try {
        const userDocRef = doc(db, 'admins', userId);
        console.log('SuperAdminSidebar - Fetching from:', `admins/${userId}`);
        
        const userDoc = await getDoc(userDocRef);
        
        if (userDoc.exists()) {
          const data = userDoc.data();
          console.log('SuperAdminSidebar - User data found:', data);
          
          setUserData({
            firstName: data.firstName || '',
            lastName: data.lastName || '',
            middleInitial: data.middleInitial || '',
            suffix: data.suffix || '',
            fullName: data.fullName || `${data.firstName} ${data.lastName}`,
            role: data.role || 'super_admin',
          });
        } else {
          console.log('SuperAdminSidebar - Document does not exist at admins/' + userId);
        }
      } catch (error) {
        console.error('SuperAdminSidebar - Error fetching user data:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchUserData();
  }, [user, db]);

  // Get full name function
  const getFullName = () => {
    const nameParts = [
      userData.firstName,
      userData.middleInitial,
      userData.lastName,
      userData.suffix
    ].filter(Boolean);
    
    return nameParts.join(' ').trim() || 'Super Admin';
  };

  // Get role display name
  const getRoleDisplay = () => {
    if (userData.role === 'super_admin') {
      return 'Super Admin';
    }
    return userData.role || 'Super Admin';
  };

  // Notify parent component when collapse state changes
  useEffect(() => {
    if (onSidebarToggle) {
      onSidebarToggle(isCollapsed);
    }
  }, [isCollapsed, onSidebarToggle]);

  const handleMenuItemClick = (itemId: string) => {
    setActiveTab(itemId);
    setIsMobileMenuOpen(false);
  };

  const handleProfileClick = () => {
    setActiveTab('profile');
    setIsMobileMenuOpen(false);
  };

  const toggleSidebar = () => {
    setIsCollapsed(!isCollapsed);
  };

  const toggleMobileSidebar = () => {
    setIsMobileMenuOpen(!isMobileMenuOpen);
  };

  return (
    <>
      {/* Mobile Arrow Toggle Button */}
      <button
        onClick={toggleMobileSidebar}
        className={`lg:hidden fixed top-1/2 transform -translate-y-1/2 z-50 bg-green-600 hover:bg-green-700 p-1 shadow-lg transition-all duration-300 ${
          isMobileMenuOpen 
            ? 'left-60 rounded-l-full' 
            : 'left-0 rounded-r-full'
        }`}
      >
        {isMobileMenuOpen ? (
          <ChevronLeft className="w-4 h-4 text-white" />
        ) : (
          <ChevronRight className="w-4 h-4 text-white" />
        )}
      </button>

      {/* Mobile Overlay */}
      {isMobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black bg-opacity-50 z-30"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar */}
      <div className={`
        bg-gradient-to-b from-green-600 to-green-700 shadow-xl h-screen fixed left-0 top-0 z-40 transform transition-all duration-300 ease-in-out flex flex-col
        ${isMobileMenuOpen ? 'translate-x-0 w-64' : '-translate-x-full w-64 lg:translate-x-0'}
        ${isCollapsed && !isMobileMenuOpen ? 'lg:w-16' : 'lg:w-64'}
      `}>
        {/* Header */}
        <div className={`p-6 border-b border-green-500/30 transition-all duration-300 ${isCollapsed ? 'lg:p-3' : ''}`}>
          {!isCollapsed || isMobileMenuOpen ? (
            <div className="flex items-center justify-between">
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-lg overflow-hidden flex-shrink-0">
                  <img
                    src="/ricecue_logo.png"
                    alt="RiceCue Logo"
                    className="w-8 h-8 object-contain"
                  />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white">RiceCue</h1>
                  <p className="text-green-100 text-xs">Super Admin Dashboard</p>
                </div>
              </div>
              
              {/* Desktop Collapse Button */}
              <button
                onClick={toggleSidebar}
                className="hidden lg:flex items-center justify-center p-1 rounded-lg bg-green-500/30 hover:bg-green-500/50 transition-colors duration-200"
              >
                <ChevronLeft className="w-4 h-4 text-green-100" />
              </button>
            </div>
          ) : (
            <div className="hidden lg:flex flex-col items-center">
              <div className="w-10 h-10 bg-white rounded-xl flex items-center justify-center shadow-lg overflow-hidden">
                <img
                  src="/ricecue_logo.png"
                  alt="RiceCue Logo"
                  className="w-8 h-8 object-contain"
                />
              </div>
              {/* Collapsed state expand button */}
              <button
                onClick={toggleSidebar}
                className="flex items-center justify-center mt-3 p-1 rounded-lg bg-green-500/30 hover:bg-green-500/50 transition-colors duration-200"
              >
                <ChevronRight className="w-4 h-4 text-green-100" />
              </button>
            </div>
          )}
        </div>

        {/* Navigation */}
        <nav className={`mt-6 flex-1 transition-all duration-300 ${isCollapsed && !isMobileMenuOpen ? 'lg:px-2' : 'px-3'}`}>
          {menuItems.map((item) => {
            const Icon = item.icon;
            const notificationCount = item.id === 'farmers' ? newCounts.farmers : 
                                     item.id === 'monitoring' ? newCounts.monitoring :
                                     item.id === 'admins' ? newCounts.admins : 0;
            const hasNotification = notificationCount > 0;
            
            return (
              <div key={item.id} className="relative group">
                <button
                  onClick={() => handleMenuItemClick(item.id)}
                  className={`w-full flex items-center px-4 py-3 mb-2 text-left transition-all duration-200 rounded-xl relative ${
                    isCollapsed && !isMobileMenuOpen ? 'lg:justify-center lg:px-2' : 'space-x-3'
                  } ${
                    activeTab === item.id
                      ? 'bg-white text-green-700 shadow-lg transform scale-105'
                      : 'text-green-100 hover:bg-green-500/30 hover:text-white'
                  }`}
                >
                  <div className="relative flex-shrink-0">
                    <Icon className="w-4 sm:w-5 h-4 sm:h-5" />
                    {hasNotification && (
                      <span className="absolute -top-1 -right-1 w-2 h-2 bg-red-500 rounded-full animate-pulse"></span>
                    )}
                  </div>
                  <span className={`font-medium text-sm sm:text-base transition-all duration-300 ${
                    isCollapsed && !isMobileMenuOpen ? 'lg:hidden' : 'block'
                  }`}>
                    {item.label}
                  </span>
                  {hasNotification && (!isCollapsed || isMobileMenuOpen) && (
                    <span className="ml-auto bg-red-500 text-white text-xs font-bold px-2 py-0.5 rounded-full min-w-[20px] text-center">
                      {notificationCount > 99 ? '99+' : notificationCount}
                    </span>
                  )}
                </button>
                
                {/* Tooltip for collapsed state - only on desktop */}
                {isCollapsed && !isMobileMenuOpen && (
                  <div className="hidden lg:block absolute left-full top-1/2 transform -translate-y-1/2 ml-2 px-3 py-2 bg-gray-800 text-white text-sm rounded-lg shadow-lg opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap z-50">
                    {item.label}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        {/* Profile Section */}
        <div className={`mb-4 transition-all duration-300 ${isCollapsed && !isMobileMenuOpen ? 'lg:px-2' : 'px-3'}`}>
          <div className="relative group">
            <button
              onClick={handleProfileClick}
              className={`w-full flex items-center px-4 py-3 text-left transition-all duration-200 rounded-xl ${
                isCollapsed && !isMobileMenuOpen ? 'lg:justify-center lg:px-2' : 'space-x-3'
              } ${
                activeTab === 'profile'
                  ? 'bg-white text-green-700 shadow-lg'
                  : 'text-green-100 hover:bg-green-500/30 hover:text-white'
              }`}
            >
              <div className={`w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 ${
                activeTab === 'profile' ? 'bg-green-100' : 'bg-green-500/30'
              }`}>
                <User className={`w-4 h-4 ${
                  activeTab === 'profile' ? 'text-green-600' : 'text-green-100'
                }`} />
              </div>
              <div className={`flex-1 min-w-0 transition-all duration-300 ${
                isCollapsed && !isMobileMenuOpen ? 'lg:hidden' : 'block'
              }`}>
                {loading ? (
                  <>
                    <div className="h-4 bg-green-400/30 rounded animate-pulse mb-1"></div>
                    <div className="h-3 bg-green-400/30 rounded animate-pulse w-20"></div>
                  </>
                ) : (
                  <>
                    <p className={`font-medium text-sm truncate ${
                      activeTab === 'profile' ? 'text-green-700' : 'text-green-100'
                    }`}>{getFullName()}</p>
                    <p className={`text-xs truncate ${
                      activeTab === 'profile' ? 'text-green-600' : 'text-green-200'
                    }`}>{getRoleDisplay()}</p>
                  </>
                )}
              </div>
            </button>
            
            {/* Tooltip for collapsed profile - only on desktop */}
            {isCollapsed && !isMobileMenuOpen && !loading && (
              <div className="hidden lg:block absolute left-full top-1/2 transform -translate-y-1/2 ml-2 px-3 py-2 bg-gray-800 text-white text-sm rounded-lg shadow-lg opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none whitespace-nowrap z-50">
                <p className="font-medium">{getFullName()}</p>
                <p className="text-xs text-gray-300">{getRoleDisplay()}</p>
              </div>
            )}
          </div>
        </div>

        {/* Bottom branding */}
        {(!isCollapsed || isMobileMenuOpen) && (
          <div className="p-6">
            <div className="bg-green-500/20 rounded-xl p-4 text-center">
              <p className="text-green-100 text-xs">Powered by RiceCue</p>
              <p className="text-green-200 text-xs font-medium">
                Rice Leaf Disease Detection and Treatment Recommendation System
              </p>
            </div>
          </div>
        )}
      </div>
    </>
  );
};

export default SuperAdminSidebar;