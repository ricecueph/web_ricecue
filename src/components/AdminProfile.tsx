import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { User, Lock, LogOut, ArrowLeft, Shield, Eye, EyeOff, Edit, X, Mail, Phone, MapPin, Calendar, UserCheck, CheckCircle, XCircle, AlertCircle } from 'lucide-react';
import { Firestore, doc, getDoc, updateDoc, collection, setDoc } from 'firebase/firestore';
import { createUserWithEmailAndPassword, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { auth as firebaseAuth } from '../firebaseauth/myfirebase';

interface AdminProfileProps {
  user: any;
  db: Firestore;
  auth: any;
  onLogout: () => void;
  onBack: () => void;
}

// Toast interface
interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

type ActiveView = 'profile' | 'editProfile';

// Helper function to log admin activities
const logAdminActivity = async (
  db: Firestore,
  userId: string,
  action: string,
  details?: any
) => {
  try {
    const logsRef = collection(db, 'activityLogs');

    // Get admin data
    const adminRef = doc(db, 'admins', userId);
    const adminDoc = await getDoc(adminRef);
    const adminData = adminDoc.exists() ? adminDoc.data() : {};

    await setDoc(doc(logsRef), {
      userId: userId,
      userName: adminData.fullName || `${adminData.firstName || ''} ${adminData.lastName || ''}`.trim(),
      email: adminData.email || '',
      role: adminData.role || 'admin',
      action: action,
      details: details || {},
      timestamp: new Date(),
      status: 'success',
      createdAt: new Date().toISOString()
    });
  } catch (error) {
    console.error('Error logging activity:', error);
  }
};

const AdminProfile: React.FC<AdminProfileProps> = ({ user, db, auth, onLogout, onBack }) => {
  const [activeView, setActiveView] = useState<ActiveView>('profile');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [userData, setUserData] = useState<any>({});
  const [toasts, setToasts] = useState<Toast[]>([]);

  const [editedData, setEditedData] = useState({
    firstName: '',
    lastName: '',
    middleInitial: '',
    suffix: '',
    email: '',
    mobileNumber: '',
    gender: '',
    street: '',
    barangay: '',
    municipality: '',
    province: '',
    birthDay: '',
    birthMonth: '',
    birthYear: ''
  });

  // Toast notification function
  const showToast = (message: string, type: 'success' | 'error' | 'info') => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, message, type }]);

    setTimeout(() => {
      setToasts(prev => prev.filter(toast => toast.id !== id));
    }, 5000);
  };

  const removeToast = (id: number) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  };

  // Fetch user data from Firestore
  useEffect(() => {
    const fetchUserData = async () => {
      const userId = user?.id || user?.uid;

      if (!userId || !db) {
        setLoading(false);
        return;
      }

      try {
        const userDocRef = doc(db, 'admins', userId);
        const userDoc = await getDoc(userDocRef);

        if (userDoc.exists()) {
          const data = userDoc.data();

          let regDate = '';
          if (data.registrationCompletedDate) {
            if (data.registrationCompletedDate.toDate) {
              regDate = data.registrationCompletedDate.toDate().toISOString().split('T')[0];
            } else if (typeof data.registrationCompletedDate === 'string') {
              regDate = data.registrationCompletedDate.split('T')[0];
            }
          }

          setUserData({
            id: userDoc.id,
            firstName: data.firstName || '',
            lastName: data.lastName || '',
            middleInitial: data.middleInitial || '',
            suffix: data.suffix || '',
            fullName: data.fullName || `${data.firstName} ${data.lastName}`,
            email: data.email || '',
            homeAddress: data.fullAddress || data.barangay || '',
            mobileNumber: String(data.mobileNumber || ''),
            status: data.accountStatus || 'Pending',
            gender: data.sex || data.gender || '',
            role: data.role || 'admin',
            street: data.street || '',
            municipality: data.municipality || '',
            province: data.province || '',
            barangay: data.barangay || '',
            fullAddress: data.fullAddress || '',
            birthDate: data.birthDate || '',
            birthDay: String(data.birthDay || ''),
            birthMonth: String(data.birthMonth || ''),
            birthYear: String(data.birthYear || ''),
            age: data.age || 0,
            registrationDate: regDate,
          });
        }
      } catch (error) {
        console.error('Error fetching user data:', error);
        showToast('Error loading profile data.', 'error');
      } finally {
        setLoading(false);
      }
    };

    fetchUserData();
  }, [user, db]);

  const formatBirthday = (day: string, month: string, year: string) => {
    if (!day || !month || !year) return '';
    const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const monthName = monthNames[parseInt(month) - 1] || month;
    return `${monthName} ${day}, ${year}`;
  };

  const formatDate = (date: string) => {
    if (!date) return '';
    const d = new Date(date);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  const getFullName = () => {
    const nameParts = [
      userData.firstName,
      userData.middleInitial,
      userData.lastName,
      userData.suffix
    ].filter(Boolean);

    return nameParts.join(' ').trim() || 'Admin User';
  };

  const getFullAddress = () => {
    const addressParts = [userData.street, userData.barangay, userData.municipality, userData.province].filter(Boolean);
    return addressParts.join(', ') || 'Not specified';
  };

  const handleEditProfile = () => {
    setEditedData({
      firstName: userData.firstName,
      lastName: userData.lastName,
      middleInitial: userData.middleInitial || '',
      suffix: userData.suffix || '',
      email: userData.email,
      mobileNumber: userData.mobileNumber || '',
      gender: userData.gender || '',
      street: userData.street || '',
      barangay: userData.barangay || '',
      municipality: userData.municipality || '',
      province: userData.province || '',
      birthDay: userData.birthDay || '',
      birthMonth: userData.birthMonth || '',
      birthYear: userData.birthYear || ''
    });
    setActiveView('editProfile');
  };

  const handleSaveEdit = async () => {
    if (!editedData.firstName.trim() || !editedData.lastName.trim() || !editedData.email.trim()) {
      showToast('Please fill in all required fields', 'error');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(editedData.email)) {
      showToast('Please enter a valid email address', 'error');
      return;
    }

    setIsSaving(true);

    try {
      const userId = userData.id || user?.id || user?.uid;

      if (!db || !userId) {
        throw new Error('Database not initialized');
      }

      const adminDocRef = doc(db, 'admins', userId);

      await updateDoc(adminDocRef, {
        firstName: editedData.firstName.trim(),
        lastName: editedData.lastName.trim(),
        middleInitial: editedData.middleInitial.trim(),
        suffix: editedData.suffix.trim(),
        email: editedData.email.trim(),
        mobileNumber: Number(editedData.mobileNumber.trim()) || editedData.mobileNumber.trim(),
        sex: editedData.gender,
        street: editedData.street.trim(),
        barangay: editedData.barangay.trim(),
        municipality: editedData.municipality.trim(),
        province: editedData.province.trim(),
        birthDay: editedData.birthDay ? Number(editedData.birthDay) : '',
        birthMonth: editedData.birthMonth ? Number(editedData.birthMonth) : '',
        birthYear: editedData.birthYear ? Number(editedData.birthYear) : '',
        fullAddress: `${editedData.street.trim()}, ${editedData.barangay.trim()}, ${editedData.municipality.trim()}, ${editedData.province.trim()}`,
        fullName: `${editedData.firstName.trim()} ${editedData.middleInitial.trim() ? editedData.middleInitial.trim() + ' ' : ''}${editedData.lastName.trim()}${editedData.suffix.trim() ? ' ' + editedData.suffix.trim() : ''}`,
        updatedAt: new Date().toISOString()
      });

      setUserData({
        ...userData,
        firstName: editedData.firstName.trim(),
        lastName: editedData.lastName.trim(),
        middleInitial: editedData.middleInitial.trim(),
        suffix: editedData.suffix.trim(),
        email: editedData.email.trim(),
        mobileNumber: editedData.mobileNumber.trim(),
        gender: editedData.gender,
        sex: editedData.gender,
        street: editedData.street.trim(),
        barangay: editedData.barangay.trim(),
        municipality: editedData.municipality.trim(),
        province: editedData.province.trim(),
        birthDay: editedData.birthDay,
        birthMonth: editedData.birthMonth,
        birthYear: editedData.birthYear,
        fullAddress: `${editedData.street.trim()}, ${editedData.barangay.trim()}, ${editedData.municipality.trim()}, ${editedData.province.trim()}`,
        fullName: `${editedData.firstName.trim()} ${editedData.middleInitial.trim() ? editedData.middleInitial.trim() + ' ' : ''}${editedData.lastName.trim()}${editedData.suffix.trim() ? ' ' + editedData.suffix.trim() : ''}`
      });

      // Log activity
      await logAdminActivity(
        db,
        userId,
        'Profile updated',
        { 
          updatedFields: Object.keys(editedData),
          timestamp: new Date().toISOString()
        }
      );

      showToast('Profile updated successfully!', 'success');
      setActiveView('profile');

    } catch (error: any) {
      console.error('Error updating profile:', error);
      showToast(`Failed to update profile: ${error.message}`, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoutClick = () => {
    setShowLogoutConfirm(true);
  };

  const confirmLogout = async () => {
    const userId = userData.id || user?.id || user?.uid;

    // Log logout activity
    if (userId && db) {
      await logAdminActivity(
        db,
        userId,
        'User logged out',
        { timestamp: new Date().toISOString() }
      );
    }

    onLogout();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50">
        <div className="text-center">
          <div className="w-16 h-16 border-4 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-gray-600 text-lg">Loading profile...</p>
        </div>
      </div>
    );
  }

  return (
    <>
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
            {toast.type === 'success' && <CheckCircle className="w-5 h-5 text-green-600 flex-shrink-0 mt-0.5" />}
            {toast.type === 'error' && <XCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />}
            {toast.type === 'info' && <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />}

            <p className={`flex-1 text-sm ${
              toast.type === 'success' ? 'text-green-800' :
              toast.type === 'error' ? 'text-red-800' : 'text-blue-800'
            }`}>
              {toast.message}
            </p>

            <button onClick={() => removeToast(toast.id)} className={`flex-shrink-0 ${
              toast.type === 'success' ? 'text-green-600 hover:text-green-800' :
              toast.type === 'error' ? 'text-red-600 hover:text-red-800' :
              'text-blue-600 hover:text-blue-800'
            }`}>
              <X className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Logout Confirmation */}
      {showLogoutConfirm && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6">
            <h3 className="text-xl font-bold text-gray-800 mb-4">Confirm Logout</h3>
            <p className="text-gray-600 mb-6">Are you sure you want to log out of your account?</p>
            <div className="flex gap-3">
              <button
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 px-6 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl font-semibold transition-all"
              >
                Cancel
              </button>
              <button
                onClick={confirmLogout}
                className="flex-1 px-6 py-3 bg-gradient-to-r from-red-500 to-red-600 hover:from-red-600 hover:to-red-700 text-white rounded-xl font-semibold transition-all"
              >
                Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Container with space-y-6 */}
      <div className="space-y-6">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <User className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Admin Profile</h1>
              <p className="text-sm sm:text-base text-gray-600">Manage your account settings and preferences</p>
            </div>
          </div>
          <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
        </div>

        {/* Main Profile Card */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
          <div className="p-6 sm:p-8 lg:p-10">
            {/* Mobile: Stacked (Navigation on top, Content below) | Desktop: Side by side */}
            <div className="flex flex-col lg:flex-row gap-8 lg:gap-12">

              {/* Left Sidebar */}
              <div className="lg:w-80 bg-white lg:border-r border-gray-200 p-6 rounded-2xl lg:rounded-none">
                <div className="flex flex-col items-center mb-6">
                  {/* Profile Picture */}
                  <div className="relative mb-4">
                    <div className="w-32 h-32 bg-gradient-to-br from-green-500 to-green-600 rounded-full flex items-center justify-center shadow-lg">
                      <div className="w-28 h-28 bg-white rounded-full flex items-center justify-center p-1">
                        <img
                          src="/cao.jpg"
                          alt="Profile"
                          className="w-full h-full object-cover rounded-full"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Name and Role */}
                  <h2 className="text-xl font-bold text-gray-800 text-center mb-1">{getFullName()}</h2>
                </div>

                {/* Navigation Buttons */}
                <nav className="flex flex-row lg:flex-col gap-1.5 lg:gap-1 w-full">
                  <button
                    onClick={() => setActiveView('profile')}
                    className={`flex-1 flex items-center justify-center lg:justify-start gap-1.5 lg:gap-3 px-2 lg:px-4 py-2 lg:py-3 rounded-lg font-medium transition-all ${
                      activeView === 'profile'
                        ? 'bg-green-100 text-green-700 shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    <User className="w-4 h-4 lg:w-5 lg:h-5" />
                    <span className="text-xs sm:text-sm lg:text-base">Personal Information</span>
                  </button>

                  <button
                    onClick={handleLogoutClick}
                    className="flex-1 flex items-center justify-center lg:justify-start gap-1.5 lg:gap-3 px-2 lg:px-4 py-2 lg:py-3 rounded-lg font-medium text-red-600 hover:bg-red-50 transition-all"
                  >
                    <LogOut className="w-4 h-4 lg:w-5 lg:h-5" />
                    <span className="text-xs sm:text-sm lg:text-base">Logout</span>
                  </button>
                </nav>


              </div>

              {/* Right Content Area - Shows BELOW navigation on mobile, RIGHT on desktop */}
              <div className="flex-1 min-w-0">

                {/* Profile View */}
                {activeView === 'profile' && (
                  <div>
                    <div className="mb-6">
                      <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-2">Personal Information</h2>
                      <p className="text-sm sm:text-base text-gray-600">View your profile details</p>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 mb-6">
                      {/* Contact Information */}
                      <div className="bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                          <Mail className="w-5 h-5 text-gray-600" />
                          Contact Information
                        </h3>
                        <div className="space-y-3">
                          <div>
                            <p className="text-xs sm:text-sm text-gray-600 font-medium mb-1">Email</p>
                            <p className="text-sm sm:text-base text-gray-900 font-medium break-all">{userData.email || 'Not provided'}</p>
                          </div>
                          <div>
                            <p className="text-xs sm:text-sm text-gray-600 font-medium mb-1">Phone</p>
                            <p className="text-sm sm:text-base text-gray-900 font-mono font-medium">{userData.mobileNumber || 'Not provided'}</p>
                          </div>
                        </div>
                      </div>

                      {/* Personal Details */}
                      <div className="bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                          <User className="w-5 h-5 text-gray-600" />
                          Personal Details
                        </h3>
                        <div className="space-y-3">
                          <div>
                            <p className="text-xs sm:text-sm text-gray-600 font-medium mb-1">Gender</p>
                            <p className="text-sm sm:text-base text-gray-900 font-medium">{userData.gender || 'Not specified'}</p>
                          </div>
                          {userData.birthDay && userData.birthMonth && userData.birthYear && (
                            <div>
                              <p className="text-xs sm:text-sm text-gray-600 font-medium mb-1">Birthday</p>
                              <p className="text-sm sm:text-base text-gray-900 font-medium">{formatBirthday(userData.birthDay, userData.birthMonth, userData.birthYear)}</p>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Address Information */}
                      <div className="lg:col-span-2 bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4 flex items-center gap-2">
                          <MapPin className="w-5 h-5 text-gray-600" />
                          Address Information
                        </h3>
                        <div>
                          <p className="text-xs sm:text-sm text-gray-600 font-medium mb-1">Complete Address</p>
                          <p className="text-sm sm:text-base text-gray-900 font-medium">{getFullAddress()}</p>
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        onClick={handleEditProfile}
                        className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl transition-all transform hover:scale-105"
                      >
                        Edit Profile
                      </button>
                    </div>
                  </div>
                )}

                {/* Edit Profile View */}
                {activeView === 'editProfile' && (
                  <div>
                    <div className="mb-6">
                      <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-2">Edit Profile</h2>
                      <p className="text-sm sm:text-base text-gray-600">Update your personal information</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
                      {/* Personal Information */}
                      <div className="bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4">Personal Information</h3>
                        <div className="space-y-4">
                          <div className="grid grid-cols-2 gap-3 sm:gap-4">
                            <div>
                              <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                                First Name <span className="text-red-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={editedData.firstName}
                                onChange={(e) => setEditedData({...editedData, firstName: e.target.value})}
                                className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                                placeholder="First name"
                              />
                            </div>
                            <div>
                              <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                                Last Name <span className="text-red-500">*</span>
                              </label>
                              <input
                                type="text"
                                value={editedData.lastName}
                                onChange={(e) => setEditedData({...editedData, lastName: e.target.value})}
                                className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                                placeholder="Last name"
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-3 sm:gap-4">
                            <div>
                              <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Middle Initial</label>
                              <input
                                type="text"
                                value={editedData.middleInitial}
                                onChange={(e) => setEditedData({...editedData, middleInitial: e.target.value})}
                                className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                                placeholder="M."
                                maxLength={3}
                              />
                            </div>
                            <div>
                              <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Suffix</label>
                              <input
                                type="text"
                                value={editedData.suffix}
                                onChange={(e) => setEditedData({...editedData, suffix: e.target.value})}
                                className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                                placeholder="Jr., Sr."
                              />
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Gender</label>
                            <select
                              value={editedData.gender}
                              onChange={(e) => setEditedData({...editedData, gender: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            >
                              <option value="">Select gender</option>
                              <option value="Male">Male</option>
                              <option value="Female">Female</option>
                              <option value="Other">Other</option>
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Contact Information */}
                      <div className="bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4">Contact Information</h3>
                        <div className="space-y-4">
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                              Email <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="email"
                              value={editedData.email}
                              onChange={(e) => setEditedData({...editedData, email: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="email@example.com"
                            />
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                              Mobile Number
                            </label>
                            <input
                              type="tel"
                              value={editedData.mobileNumber}
                              onChange={(e) => {
                                const value = e.target.value.replace(/\D/g, '');
                                if (value.length <= 11) {
                                  setEditedData({ ...editedData, mobileNumber: value });
                                }
                              }}
                              maxLength={11}
                              pattern="\d{11}"
                              inputMode="numeric"
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400 font-mono"
                              placeholder="09123456789"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Birthday */}
                      <div className="md:col-span-2 bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4">Birthday</h3>
                        <div className="grid grid-cols-3 gap-3 sm:gap-4">
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Month</label>
                            <select
                              value={editedData.birthMonth}
                              onChange={(e) => setEditedData({...editedData, birthMonth: e.target.value})}
                              className="w-full px-2 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            >
                              <option value="">Month</option>
                              {Array.from({length: 12}, (_, i) => (
                                <option key={i + 1} value={i + 1}>
                                  {new Date(0, i).toLocaleString('default', { month: 'long' })}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Day</label>
                            <select
                              value={editedData.birthDay}
                              onChange={(e) => setEditedData({...editedData, birthDay: e.target.value})}
                              className="w-full px-2 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            >
                              <option value="">Day</option>
                              {Array.from({length: 31}, (_, i) => (
                                <option key={i + 1} value={i + 1}>{i + 1}</option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Year</label>
                            <select
                              value={editedData.birthYear}
                              onChange={(e) => setEditedData({...editedData, birthYear: e.target.value})}
                              className="w-full px-2 sm:px-4 py-2 sm:py-2.5 text-xs sm:text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            >
                              <option value="">Year</option>
                              {Array.from({length: 100}, (_, i) => {
                                const year = new Date().getFullYear() - i;
                                return <option key={year} value={year}>{year}</option>;
                              })}
                            </select>
                          </div>
                        </div>
                      </div>

                      {/* Address */}
                      <div className="md:col-span-2 bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200">
                        <h3 className="text-base sm:text-lg font-bold text-gray-800 mb-4">Address Information</h3>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
                          <div className="md:col-span-2">
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Street Address</label>
                            <input
                              type="text"
                              value={editedData.street}
                              onChange={(e) => setEditedData({...editedData, street: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="Street address"
                            />
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Barangay</label>
                            <input
                              type="text"
                              value={editedData.barangay}
                              onChange={(e) => setEditedData({...editedData, barangay: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="Barangay"
                            />
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Municipality</label>
                            <input
                              type="text"
                              value={editedData.municipality}
                              onChange={(e) => setEditedData({...editedData, municipality: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="Municipality"
                            />
                          </div>
                          <div className="md:col-span-2">
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">Province</label>
                            <input
                              type="text"
                              value={editedData.province}
                              onChange={(e) => setEditedData({...editedData, province: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="Province"
                            />
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 sm:gap-4 mt-6 sm:mt-8">
                      <button
                        onClick={() => setActiveView('profile')}
                        disabled={isSaving}
                        className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl font-semibold transition-all disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleSaveEdit}
                        disabled={isSaving}
                        className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {isSaving ? (
                          <>
                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                            <span>Saving...</span>
                          </>
                        ) : (
                          <span>Save Changes</span>
                        )}
                      </button>
                    </div>
                  </div>
                )}

              </div>
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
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
    </>
  );
};

export default AdminProfile;