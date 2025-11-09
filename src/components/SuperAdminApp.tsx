import React, { useState } from 'react';
import { Firestore } from 'firebase/firestore'; // Import Firestore type
import SuperAdminSidebar from './SuperAdminSidebar';
import Overview from './Overview';
import AnnouncementList from './AnnouncementList';
import AdminManagement from './AdminManagement';
import FarmersManagement from './FarmersManagement';
import CaseMonitoring from './CaseMonitoring';
import ProfilePage from './ProfilePage';
import Reports from './Reports';
import MapPage from './MapPage'; // ✅ Import MapPage

interface SuperAdminAppProps {
  user: any;
  onLogout: () => void;
  db: Firestore;
}

function SuperAdminApp({ user, onLogout, db }: SuperAdminAppProps) {
  const [activeTab, setActiveTab] = useState('overview');
  // Add state to track sidebar collapse state
  const [isCollapsed, setIsCollapsed] = useState(false);

  const renderContent = () => {
    switch (activeTab) {
      case 'overview':
        return (
          <>
            {/* Custom Header for Overview */}
            <div className="mb-6">
              <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
                <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 bg-white rounded-xl flex items-center justify-center shadow-lg overflow-hidden">
                    <img
                      src="/ricecue_logo.png"
                      alt="RiceCue Logo"
                      className="w-6 h-6 sm:w-8 sm:h-8 object-contain"
                    />
                  </div>
                  <div>
                    <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">
                      RiceCue Super Admin Dashboard
                    </h1>
                    <p className="text-sm sm:text-base text-gray-600">
                      Rice Leaf Disease Detection and Treatment Recommendation System
                    </p>
                  </div>
                </div>
                <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
              </div>
            </div>

            <Overview db={db} />
          </>
        );
      case 'admins':
        return <AdminManagement db={db} currentUser={user} />
      case 'farmers':
        return <FarmersManagement db={db} currentUser={user} />
      case 'monitoring':
        return <CaseMonitoring db={db} currentUser={user} />
      case 'reports':
        return <Reports db={db} />;
      case 'map': // ✅ Show MapPage when Map is selected - PASS isCollapsed prop
        return <MapPage db={db} isCollapsed={isCollapsed} />;
      case 'announcement':
        return <AnnouncementList db={db} user={user} currentUser={user} />
      case 'profile':
        return <ProfilePage user={user} onLogout={onLogout} onBack={() => setActiveTab('overview')} db={db} />;
      default:
        return <Overview db={db} />;
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <SuperAdminSidebar 
        activeTab={activeTab} 
        setActiveTab={setActiveTab} 
        onLogout={onLogout} 
        user={user}
        db={db} // ✅ FIXED: Added db prop
        onSidebarToggle={setIsCollapsed} // Pass callback to get collapse state
      />
      
      {/* Main Content Area - FOR MAP: Remove margins completely when map is active */}
      {activeTab === 'map' ? (
        // Map gets full viewport, no padding/margins from container
        <div className="fixed inset-0 z-10 overflow-hidden">
          {renderContent()}
        </div>
      ) : (
        // Regular content with responsive margins
        <div className={`
          transition-all duration-300 ease-in-out
          p-2 sm:p-4 lg:p-6
          ${isCollapsed ? 'lg:ml-16' : 'lg:ml-64'}
          min-h-screen
        `}>
          <div className="w-full">
            <div className="pt-0.5 lg:pt-2">
              {renderContent()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SuperAdminApp;