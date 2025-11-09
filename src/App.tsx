import React, { useState } from 'react';
import {TrendingUp } from 'lucide-react';
import Sidebar from './components/Sidebar';
import Overview from './components/Overview';
import AnnouncementList from './components/AnnouncementList';
import MessageList from './components/MessageList';
import MessageDetail from './components/MessageDetail';
import CreateAnnouncement from './components/CreateAnnouncement';
import AdminManagement from './components/AdminManagement';
import FarmersManagement from './components/FarmersManagement';
import CaseMonitoring from './components/CaseMonitoring';
import Login from './components/Login';
import Register from './components/Register';
import EmailVerification from './components/EmailVerification';

function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [announcementView, setAnnouncementView] = useState<'list' | 'create'>('list');
  const [announcementTab, setAnnouncementTab] = useState<'announcement' | 'messages'>('announcement');
  const [messageView, setMessageView] = useState<'list' | 'detail'>('list');
  const [selectedMessageId, setSelectedMessageId] = useState<number | null>(null);
  const [authPage, setAuthPage] = useState<'login' | 'register' | 'verify'>('login');
  const [verificationEmail, setVerificationEmail] = useState('');
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  const handleMessageClick = (messageId: number) => {
    setSelectedMessageId(messageId);
    setMessageView('detail');
  };

  const handleBackToMessages = () => {
    setMessageView('list');
    setSelectedMessageId(null);
  };

  const handleAnnouncementTabChange = (tab: 'announcement' | 'messages') => {
    setAnnouncementTab(tab);
    // Reset message view when switching tabs
    setMessageView('list');
    setSelectedMessageId(null);
  };

  const handleLogin = () => {
    setIsLoggedIn(true);
  };

  const handleRegistrationSuccess = (email: string) => {
    setVerificationEmail(email);
    setAuthPage('verify');
  };

  if (!isLoggedIn) {
    if (authPage === 'login') {
      return <Login onLogin={handleLogin} onRegister={() => setAuthPage('register')} />;
    } else if (authPage === 'register') {
      return <Register onBack={() => setAuthPage('login')} onRegistrationSuccess={handleRegistrationSuccess} />;
    } else {
      return <EmailVerification email={verificationEmail} onVerificationSuccess={() => setAuthPage('login')} />;
    }
  }

  const renderAnnouncementContent = () => {
    if (announcementView === 'create') {
      return <CreateAnnouncement onBack={() => setAnnouncementView('list')} />;
    }

    // Always show header and tabs for announcement section
    const renderWithHeaderAndTabs = (content: React.ReactNode) => (
      <div className="space-y-4 md:space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between space-y-4 sm:space-y-0">
          <h1 className="text-2xl md:text-3xl font-bold text-gray-800">Announcement</h1>
          {/* Only show Create button in announcement tab */}
          {announcementTab === 'announcement' && (
            <button
              onClick={() => setAnnouncementView('create')}
              className="bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white px-6 py-3 rounded-xl font-semibold flex items-center justify-center space-x-2 transition-all duration-200 shadow-lg hover:shadow-xl transform hover:scale-105"
            >
              <span>Create New</span>
              <span className="text-lg">+</span>
            </button>
          )}
        </div>

        {/* Tabs */}
        <div className="flex space-x-2 bg-gray-100 p-1.5 rounded-xl w-full sm:w-fit overflow-x-auto">
          <button 
            onClick={() => handleAnnouncementTabChange('announcement')}
            className={`px-6 py-3 rounded-lg font-semibold whitespace-nowrap transition-all duration-200 ${
              announcementTab === 'announcement' 
                ? 'bg-white text-green-700 shadow-md transform scale-105' 
                : 'text-gray-600 hover:text-gray-800 hover:bg-gray-50'
            }`}
          >
            Announcement
          </button>
          <button 
            onClick={() => handleAnnouncementTabChange('messages')}
            className={`px-6 py-3 rounded-lg font-semibold whitespace-nowrap transition-all duration-200 ${
              announcementTab === 'messages' 
                ? 'bg-white text-green-700 shadow-md transform scale-105' 
                : 'text-gray-600 hover:text-gray-800 hover:bg-gray-50'
            }`}
          >
            Messages
          </button>
        </div>

        {content}
      </div>
    );

    if (announcementTab === 'messages') {
      if (messageView === 'detail' && selectedMessageId) {
        return renderWithHeaderAndTabs(
          <MessageDetail messageId={selectedMessageId} onBack={handleBackToMessages} />
        );
      }
      return renderWithHeaderAndTabs(
        <MessageList onMessageClick={handleMessageClick} />
      );
    }

    return (
      <AnnouncementList 
        onCreateNew={() => setAnnouncementView('create')}
        onTabChange={handleAnnouncementTabChange}
        activeTab={announcementTab}
      />
    );
  };

  const renderContent = () => {
    switch (activeTab) {
      case 'overview':
        return <Overview />;
      case 'admins':
        return <AdminManagement />;
      case 'farmers':
        return <FarmersManagement />;
      case 'monitoring':
        return <CaseMonitoring />;
      case 'reports':
        return (
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-8 text-center">
            <div className="w-16 h-16 bg-gradient-to-br from-purple-500 to-purple-600 rounded-2xl flex items-center justify-center mx-auto mb-4">
              <TrendingUp className="w-8 h-8 text-white" />
            </div>
            <h2 className="text-2xl font-bold text-gray-800 mb-4">Reports and Analytics</h2>
            <p className="text-gray-600">Comprehensive analytics dashboard coming soon...</p>
          </div>
        );
      case 'announcement':
        return renderAnnouncementContent();
      default:
        return <Overview />;
    }
  };

  const handleTabChange = (tab: string) => {
    setActiveTab(tab);
    // Reset announcement states when switching tabs
    if (tab !== 'announcement') {
      setAnnouncementView('list');
      setAnnouncementTab('announcement');
      setMessageView('list');
      setSelectedMessageId(null);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100">
      <Sidebar activeTab={activeTab} setActiveTab={handleTabChange} />
      
      <div className="lg:ml-64 p-6 lg:p-8">
        <div className="max-w-7xl mx-auto">
          {activeTab !== 'announcement' && activeTab !== 'admins' && activeTab !== 'farmers' && activeTab !== 'monitoring' && (
            <div className="mb-8 pt-12 lg:pt-0">
              <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-6 lg:p-8">
                <div className="flex items-center space-x-4 mb-4">
                  <div className="w-10 sm:w-12 h-10 sm:h-12 bg-white rounded-xl flex items-center justify-center shadow-lg overflow-hidden">
                    <img 
                      src="/ricecue_logo.png" 
                      alt="RiceCue Logo" 
                      className="w-8 sm:w-10 h-8 sm:h-10 object-contain"
                    />
                  </div>
                  <div>
                    <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">RiceCue Admin Dashboard</h1>
                    <p className="text-gray-600 text-sm sm:text-base">Rice Leaf Disease Detection and Treatment Recommendation System</p>
                  </div>
                </div>
                <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
              </div>
            </div>
          )}
          
          <div className="pt-12 lg:pt-0">
            {renderContent()}
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;