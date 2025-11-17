import React, { useState, useEffect, useRef } from 'react';
import { User, Lock, LogOut, Shield, FileText, UserPlus, CheckCircle, XCircle, AlertCircle, X, Mail, MapPin, Calendar, UserCheck, Eye, EyeOff, Printer, Trash2, FileDown } from 'lucide-react';
import { Firestore, doc, getDoc, updateDoc, collection, getDocs, query, orderBy, limit, setDoc, deleteDoc } from 'firebase/firestore';
import { createUserWithEmailAndPassword, EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { auth as firebaseAuth } from '../firebaseauth/myfirebase';
import * as XLSX from 'xlsx';

interface ProfilePageProps {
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

type ActiveView = 'profile' | 'editProfile' | 'activityLogs' | 'createAdmin' | 'changePassword';

// OTP Input Component
interface OTPInputProps {
  length?: number;
  onComplete: (otp: string) => void;
}

const OTPInput: React.FC<OTPInputProps> = ({ length = 6, onComplete }) => {
  const inputRef = useRef<HTMLInputElement[]>(Array(length).fill(null));
  const [OTP, setOTP] = useState<string[]>(Array(length).fill(''));

  const handleTextChange = (input: string, index: number) => {
    const newPin = [...OTP];
    newPin[index] = input;
    setOTP(newPin);

    if (input.length === 1 && index < length - 1) {
      inputRef.current[index + 1]?.focus();
    }

    if (input.length === 0 && index > 0) {
      inputRef.current[index - 1]?.focus();
    }

    if (newPin.every((digit) => digit !== '')) {
      onComplete(newPin.join(''));
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, index: number) => {
    if (e.key === 'Backspace' && !OTP[index] && index > 0) {
      inputRef.current[index - 1]?.focus();
    }
  };

  return (
    <div className="flex gap-2 sm:gap-3 justify-center">
      {Array.from({ length }, (_, index) => (
        <input
          key={index}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={OTP[index]}
          onChange={(e) => handleTextChange(e.target.value.replace(/\D/g, ''), index)}
          onKeyDown={(e) => handleKeyDown(e, index)}
          ref={(ref) => (inputRef.current[index] = ref as HTMLInputElement)}
          className="w-10 h-12 sm:w-12 sm:h-14 text-center text-xl sm:text-2xl font-bold border-2 border-gray-300 rounded-lg focus:border-green-500 focus:ring-2 focus:ring-green-200 outline-none transition-all"
        />
      ))}
    </div>
  );
};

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

const ProfilePage: React.FC<ProfilePageProps> = ({ user, db, auth, onLogout, onBack }) => {
  const [activeView, setActiveView] = useState<ActiveView>('profile');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [userData, setUserData] = useState<any>({});
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [selectedLogs, setSelectedLogs] = useState<string[]>([]);
  const [showDeleteLogsModal, setShowDeleteLogsModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  // OTP states
  const [showOTPModal, setShowOTPModal] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  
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

  const [newAdminData, setNewAdminData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: ''
  });

  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [activityLogs, setActivityLogs] = useState<any[]>([]);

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
            status: data.accountStatus || 'Active',
            gender: data.sex || data.gender || '',
            role: data.role || 'super_admin',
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
    
    return nameParts.join(' ').trim() || 'SuperAdmin';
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

    // Check if email changed
    if (editedData.email !== userData.email) {
      // Trigger OTP verification for email change
      handleChangeEmail(editedData.email);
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

  // Email change with OTP
  const handleChangeEmail = async (email: string) => {
    setOtpSending(true);
    
    try {
      const functions = getFunctions();
      const sendOTP = httpsCallable(functions, 'sendEmailOTP');
      
      await sendOTP({ newEmail: email });
      
      setNewEmail(email);
      setShowOTPModal(true);
      showToast('Verification code sent to your new email', 'success');
    } catch (error: any) {
      console.error('Error sending OTP:', error);
      showToast('Failed to send verification code. Please try again.', 'error');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOTP = async (otp: string) => {
    setOtpVerifying(true);
    
    try {
      const functions = getFunctions();
      const verifyOTP = httpsCallable(functions, 'verifyEmailOTP');
      
      await verifyOTP({ otp });
      
      showToast('Email updated successfully! Please log in again.', 'success');
      setShowOTPModal(false);
      
      setTimeout(() => {
        onLogout();
      }, 2000);
    } catch (error: any) {
      console.error('Error verifying OTP:', error);
      
      let message = 'Invalid verification code';
      if (error.message.includes('expired')) {
        message = 'Verification code has expired';
      }
      
      showToast(message, 'error');
    } finally {
      setOtpVerifying(false);
    }
  };

  const handleChangePassword = async () => {
    if (!passwordData.currentPassword || !passwordData.newPassword || !passwordData.confirmPassword) {
      showToast('Please fill in all password fields', 'error');
      return;
    }

    if (passwordData.newPassword.length < 6) {
      showToast('New password must be at least 6 characters', 'error');
      return;
    }

    if (passwordData.newPassword !== passwordData.confirmPassword) {
      showToast('New passwords do not match', 'error');
      return;
    }

    setIsSaving(true);

    try {
      const currentUser = firebaseAuth.currentUser;
      
      if (!currentUser || !currentUser.email) {
        throw new Error('No authenticated user found');
      }

      // Re-authenticate the user
      const credential = EmailAuthProvider.credential(
        currentUser.email,
        passwordData.currentPassword
      );
      
      await reauthenticateWithCredential(currentUser, credential);

      // Update password
      await updatePassword(currentUser, passwordData.newPassword);

      // Log activity
      await logAdminActivity(
        db,
        currentUser.uid,
        'Password changed',
        { timestamp: new Date().toISOString() }
      );

      showToast('Password changed successfully!', 'success');
      setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setActiveView('profile');
    } catch (error: any) {
      console.error('Error changing password:', error);
      
      let errorMessage = 'Failed to change password';
      
      if (error.code === 'auth/wrong-password') {
        errorMessage = 'Current password is incorrect';
      } else if (error.code === 'auth/weak-password') {
        errorMessage = 'New password is too weak';
      } else if (error.code === 'auth/requires-recent-login') {
        errorMessage = 'Please log out and log in again before changing your password';
      } else if (error.message) {
        errorMessage = `Failed to change password: ${error.message}`;
      }
      
      showToast(errorMessage, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Updated handleLoadActivityLogs function - fetches only registered admin logs
  const handleLoadActivityLogs = async () => {
    setActiveView('activityLogs');
    setLoadingLogs(true);
    setActivityLogs([]); // Clear existing logs while loading
    
    try {
      // First, get all registered admins
      const adminsRef = collection(db, 'admins');
      const adminsSnapshot = await getDocs(adminsRef);
      
      const adminIds = adminsSnapshot.docs.map(doc => doc.id);
      const adminData = new Map();
      
      // Store admin data for reference
      adminsSnapshot.docs.forEach(doc => {
        const data = doc.data();
        adminData.set(doc.id, {
          fullName: data.fullName || `${data.firstName || ''} ${data.lastName || ''}`.trim(),
          email: data.email || '',
          role: data.role || 'admin'
        });
      });

      // Fetch activity logs
      const logsRef = collection(db, 'activityLogs');
      const q = query(logsRef, orderBy('timestamp', 'desc'), limit(100));
      const querySnapshot = await getDocs(q);
      
      // Filter logs to only include registered admins
      const logs = querySnapshot.docs
        .map(doc => {
          const logData = doc.data();
          return {
            id: doc.id,
            ...logData
          };
        })
        .filter(log => {
          // Filter by admin ID or email
          const userId = log.userId || log.uid || log.adminId;
          const userEmail = log.email || log.userEmail;
          
          // Check if this log belongs to a registered admin
          if (userId && adminIds.includes(userId)) {
            // Enrich log data with admin info
            const admin = adminData.get(userId);
            if (admin) {
              log.userName = log.userName || admin.fullName;
              log.email = log.email || admin.email;
              log.role = log.role || admin.role;
            }
            return true;
          }
          
          // Also check by email if userId is not available
          if (userEmail) {
            for (const [adminId, admin] of adminData.entries()) {
              if (admin.email === userEmail) {
                log.userId = adminId;
                log.userName = log.userName || admin.fullName;
                log.role = log.role || admin.role;
                return true;
              }
            }
          }
          
          return false;
        });
      
      setActivityLogs(logs);
      
      if (logs.length === 0) {
        showToast('No activity logs found for registered admins', 'info');
      }
    } catch (error) {
      console.error('Error fetching activity logs:', error);
      showToast('Failed to load activity logs', 'error');
      setActivityLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  };
  

  const handleCreateAdmin = async () => {
    if (!newAdminData.firstName.trim() || !newAdminData.lastName.trim() || 
        !newAdminData.email.trim() || !newAdminData.password.trim()) {
      showToast('Please fill in all required fields', 'error');
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(newAdminData.email)) {
      showToast('Please enter a valid email address', 'error');
      return;
    }

    if (newAdminData.password.length < 6) {
      showToast('Password must be at least 6 characters', 'error');
      return;
    }

    if (newAdminData.password !== newAdminData.confirmPassword) {
      showToast('Passwords do not match', 'error');
      return;
    }

    setIsSaving(true);

    try {
      const userCredential = await createUserWithEmailAndPassword(
        firebaseAuth, 
        newAdminData.email.trim(), 
        newAdminData.password
      );
      
      const newUser = userCredential.user;

      await setDoc(doc(db, 'admins', newUser.uid), {
        firstName: newAdminData.firstName.trim(),
        lastName: newAdminData.lastName.trim(),
        fullName: `${newAdminData.firstName.trim()} ${newAdminData.lastName.trim()}`,
        email: newAdminData.email.trim(),
        role: 'super_admin',
        accountStatus: 'Active',
        isRegistrationComplete: true,
        termsAccepted: true,
        createdAt: new Date().toISOString(),
        createdBy: userData.id || user?.id || user?.uid,
        createdByName: getFullName(),
        permissions: {
          canCreateAdmins: true,
          canDeleteAdmins: true,
          canViewActivityLogs: true,
          canManageUsers: true,
          fullAccess: true
        }
      });

      // Log activity
      await logAdminActivity(
        db,
        userData.id || user?.id || user?.uid,
        `Created new Super Admin: ${newAdminData.firstName} ${newAdminData.lastName}`,
        { 
          newAdminEmail: newAdminData.email,
          timestamp: new Date().toISOString()
        }
      );

      showToast('Super Admin created successfully!', 'success');
      setNewAdminData({ firstName: '', lastName: '', email: '', password: '', confirmPassword: '' });
      setActiveView('profile');
      
    } catch (error: any) {
      console.error('Error creating admin:', error);
      let errorMessage = 'Failed to create Super Admin Account';
      
      if (error.code === 'auth/email-already-in-use') {
        errorMessage = 'This email is already registered';
      } else if (error.code === 'auth/invalid-email') {
        errorMessage = 'Invalid email format';
      } else if (error.code === 'auth/weak-password') {
        errorMessage = 'Password is too weak';
      } else if (error.message) {
        errorMessage = `Failed: ${error.message}`;
      }
      
      showToast(errorMessage, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoutClick = () => {
    setShowLogoutConfirm(true);
  };

  const confirmLogout = async () => {
    const userId = userData.id || user?.id || user?.uid;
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

  // Delete selected logs
  const handleDeleteSelectedLogs = async () => {
    if (selectedLogs.length === 0) {
      showToast('Please select logs to delete', 'error');
      return;
    }

    try {
      await Promise.all(
        selectedLogs.map(logId => deleteDoc(doc(db, 'activityLogs', logId)))
      );

      if (userData.id || user?.id || user?.uid) {
        await logAdminActivity(
          db,
          userData.id || user?.id || user?.uid,
          `Deleted ${selectedLogs.length} activity log(s)`,
          { 
            deletedCount: selectedLogs.length,
            timestamp: new Date().toISOString() 
          }
        );
      }

      setActivityLogs(activityLogs.filter(log => !selectedLogs.includes(log.id)));
      setSelectedLogs([]);
      setShowDeleteLogsModal(false);
      showToast(`${selectedLogs.length} log(s) deleted successfully`, 'success');
    } catch (error) {
      console.error('Error deleting logs:', error);
      showToast('Failed to delete logs', 'error');
    }
  };

  // Export logs to Excel
  const handleExportLogsToExcel = async () => {
    const logsData = activityLogs.map(log => ({
      'User Name': log.userName || log.email || 'Unknown User',
      'Email': log.email || '',
      'Role': log.role === 'super_admin' ? 'Super Admin' : log.role || 'Admin',
      'Action': log.action || log.activity || 'No description',
      'Status': log.status || 'completed',
      'Timestamp': formatTimestamp(log.timestamp || log.createdAt)
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(logsData);
    XLSX.utils.book_append_sheet(wb, ws, 'Activity Logs');

    const fileName = `Activity_Logs_${new Date().toISOString().split('T')[0]}.xlsx`;
    XLSX.writeFile(wb, fileName);
    setShowExportMenu(false);
    
    showToast(`Exported ${logsData.length} activity logs to Excel successfully`, 'success');
    
    if (userData.id || user?.id || user?.uid) {
      await logAdminActivity(
        db,
        userData.id || user?.id || user?.uid,
        'Exported activity logs to Excel',
        { 
          count: logsData.length, 
          fileName,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  // Export logs to CSV
  const handleExportLogsToCSV = async () => {
    const logsData = activityLogs.map(log => ({
      'User Name': log.userName || log.email || 'Unknown User',
      'Email': log.email || '',
      'Role': log.role === 'super_admin' ? 'Super Admin' : log.role || 'Admin',
      'Action': log.action || log.activity || 'No description',
      'Status': log.status || 'completed',
      'Timestamp': formatTimestamp(log.timestamp || log.createdAt)
    }));

    const headers = Object.keys(logsData[0] || {});
    const csvContent = [
      headers.join(','),
      ...logsData.map(row => headers.map(header => `"${row[header as keyof typeof row]}"`).join(','))
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `Activity_Logs_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowExportMenu(false);
    
    showToast(`Exported ${logsData.length} activity logs to CSV successfully`, 'success');
    
    if (userData.id || user?.id || user?.uid) {
      await logAdminActivity(
        db,
        userData.id || user?.id || user?.uid,
        'Exported activity logs to CSV',
        { 
          count: logsData.length,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  // Export summary report
  const handleExportLogsSummary = async () => {
    let csvContent = 'Activity Logs Summary Report\n';
    csvContent += `Generated: ${new Date().toLocaleString()}\n\n`;
    
    csvContent += 'Total Logs\n';
    csvContent += `Count,${activityLogs.length}\n\n`;
    
    csvContent += 'Status Distribution\n';
    csvContent += 'Status,Count\n';
    csvContent += `"Success",${activityLogs.filter(l => l.status === 'success').length}\n`;
    csvContent += `"Error",${activityLogs.filter(l => l.status === 'error').length}\n`;
    csvContent += `"Other",${activityLogs.filter(l => l.status !== 'success' && l.status !== 'error').length}\n\n`;
    
    csvContent += 'Role Distribution\n';
    csvContent += 'Role,Count\n';
    csvContent += `"Super Admin",${activityLogs.filter(l => l.role === 'super_admin').length}\n`;
    csvContent += `"Admin",${activityLogs.filter(l => l.role !== 'super_admin').length}\n`;
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `activity_logs_summary_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowExportMenu(false);
    
    showToast('Summary report exported successfully', 'success');
    
    if (userData.id || user?.id || user?.uid) {
      await logAdminActivity(
        db,
        userData.id || user?.id || user?.uid,
        'Exported activity logs summary report',
        { timestamp: new Date().toISOString() }
      );
    }
  };

 // Toggle checkbox functions
  const toggleLogSelection = (logId: string) => {
    setSelectedLogs(prev => {
      if (prev.includes(logId)) {
        return prev.filter(id => id !== logId);
      } else {
        return [...prev, logId];
      }
    });
  };

  const toggleAllLogs = () => {
    if (selectedLogs.length === activityLogs.length && activityLogs.length > 0) {
      setSelectedLogs([]);
    } else {
      setSelectedLogs(activityLogs.map((log, index) => log.id || `log-${index}`));
    }
  };

  const formatTimestamp = (timestamp: any) => {
    if (!timestamp) return 'N/A';
    let date;
    if (timestamp.toDate) {
      date = timestamp.toDate();
    } else if (typeof timestamp === 'string') {
      date = new Date(timestamp);
    } else {
      return 'Invalid date';
    }
    return date.toLocaleString();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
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

      {/* OTP Verification Modal */}
      {showOTPModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl p-6 sm:p-8 max-w-md w-full mx-4">
            <div className="text-center">
              <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-4">
                <Mail className="w-8 h-8 text-green-600" />
              </div>
              
              <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-2">Verify Your Email</h2>
              <p className="text-sm sm:text-base text-gray-600 mb-6">
                We've sent a 6-digit code to <strong className="break-all">{newEmail}</strong>
              </p>
              
              <OTPInput 
                length={6}
                onComplete={handleVerifyOTP}
              />
              
              {otpVerifying && (
                <div className="mt-4 flex items-center justify-center gap-2 text-blue-600">
                  <div className="w-5 h-5 border-2 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                  <span className="text-sm">Verifying...</span>
                </div>
              )}
              
              <div className="mt-6 flex flex-col sm:flex-row gap-3">
                <button
                  onClick={() => setShowOTPModal(false)}
                  className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                  disabled={otpVerifying}
                >
                  Cancel
                </button>
                <button
                  onClick={() => handleChangeEmail(newEmail)}
                  className="flex-1 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors disabled:bg-gray-400"
                  disabled={otpSending || otpVerifying}
                >
                  {otpSending ? 'Sending...' : 'Resend Code'}
                </button>
              </div>
              
              <p className="text-xs text-gray-500 mt-4">
                Code expires in 5 minutes
              </p>
            </div>
          </div>
        </div>
      )}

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
              <Shield className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Super Admin Profile</h1>
              <p className="text-sm sm:text-base text-gray-600">System administrator with full access privileges</p>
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
                <nav className="space-y-1">
                  <button
                    onClick={() => setActiveView('profile')}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all ${
                      activeView === 'profile'
                        ? 'bg-green-100 text-green-700 shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    <User className="w-5 h-5" />
                    <span>Personal Information</span>
                  </button>

                  <button
                    onClick={() => setActiveView('changePassword')}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all ${
                      activeView === 'changePassword'
                        ? 'bg-green-100 text-green-700 shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    <Lock className="w-5 h-5" />
                    <span>Change Password</span>
                  </button>

                  <button
                    onClick={handleLoadActivityLogs}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all ${
                      activeView === 'activityLogs'
                        ? 'bg-green-100 text-green-700 shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    <FileText className="w-5 h-5" />
                    <span>Activity Logs</span>
                  </button>

                  <button
                    onClick={() => setActiveView('createAdmin')}
                    className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium transition-all ${
                      activeView === 'createAdmin'
                        ? 'bg-green-100 text-green-700 shadow-sm'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    <UserPlus className="w-5 h-5" />
                    <span>Create Super Admin</span>
                  </button>

                  <button
                    onClick={handleLogoutClick}
                    className="w-full flex items-center gap-3 px-4 py-3 rounded-xl font-medium text-red-600 hover:bg-red-50 transition-all"
                  >
                    <LogOut className="w-5 h-5" />
                    <span>Logout</span>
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
                                const value = e.target.value.replace(/\D/g, ''); // remove non-numeric
                                if (value.length <= 11) {
                                  setEditedData({ ...editedData, mobileNumber: value });
                                }
                              }}
                              maxLength={11}
                              pattern="\d{11}"
                              inputMode="numeric"
                              className="w-full px-3 sm:px-4 py-2 sm:py-2.5 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400 font-mono"
                              placeholder="09XX XXX XXXX"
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

                {/* Activity Logs View - UPDATED with scrollable container, print, and delete */}
                {activeView === 'activityLogs' && (
                  <div className="flex flex-col h-full">
                    {/* Delete Confirmation Modal */}
                    {showDeleteLogsModal && (
                      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
                        <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
                          <div className="text-center">
                            <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                              <Trash2 className="w-8 h-8 text-red-600" />
                            </div>
                            <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Logs</h2>
                            <p className="text-gray-600 mb-4">
                              Are you sure you want to delete <strong>{selectedLogs.length}</strong> selected log(s)? This action cannot be undone.
                            </p>
                          </div>
                          <div className="flex gap-3">
                            <button
                              onClick={() => setShowDeleteLogsModal(false)}
                              className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                            >
                              Cancel
                            </button>
                            <button
                              onClick={handleDeleteSelectedLogs}
                              className="flex-1 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Header with actions */}
                    <div className="mb-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                      <div>
                        <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-2">Activity Logs</h2>
                        <p className="text-sm sm:text-base text-gray-600">Registered admin activity history</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <div className="relative">
                          <button
                            onClick={() => setShowExportMenu(!showExportMenu)}
                            disabled={activityLogs.length === 0}
                            className="px-4 py-2 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 disabled:from-gray-400 disabled:to-gray-500 disabled:cursor-not-allowed text-white rounded-lg font-semibold transition-all flex items-center gap-2"
                          >
                            <FileDown className="w-4 h-4" />
                            <span>Export</span>
                          </button>
                          
                          {/* Export Menu Dropdown */}
                          {showExportMenu && (
                            <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg shadow-xl border border-gray-200 z-50">
                              <div className="py-2">
                                {/* Export as CSV */}
                                <button
                                  onClick={handleExportLogsToCSV}
                                  className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                                >
                                  <FileDown className="w-4 h-4 text-green-600" />
                                  <div>
                                    <div className="font-medium">Export Data as CSV</div>
                                    <div className="text-xs text-gray-500">Download all activity logs</div>
                                  </div>
                                </button>
                                
                                {/* Export as Excel */}
                                <button
                                  onClick={handleExportLogsToExcel}
                                  className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                                >
                                  <FileDown className="w-4 h-4 text-green-600" />
                                  <div>
                                    <div className="font-medium">Export Data as Excel</div>
                                    <div className="text-xs text-gray-500">Download all activity logs</div>
                                  </div>
                                </button>
                                
                                {/* Export Summary */}
                                <button
                                  onClick={handleExportLogsSummary}
                                  className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                                >
                                  <FileDown className="w-4 h-4 text-blue-600" />
                                  <div>
                                    <div className="font-medium">Export Summary as CSV</div>
                                    <div className="text-xs text-gray-500">Download statistics summary</div>
                                  </div>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                        <button
                          onClick={() => {
                            if (selectedLogs.length > 0) {
                              setShowDeleteLogsModal(true);
                            } else {
                              showToast('Please select logs to delete', 'error');
                            }
                          }}
                          disabled={selectedLogs.length === 0}
                          className="px-4 py-2 bg-red-500 hover:bg-red-600 disabled:bg-gray-400 text-white rounded-lg font-semibold transition-all flex items-center gap-2"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>Delete ({selectedLogs.length})</span>
                        </button>
                        <button
                          onClick={async () => {
                            setLoadingLogs(true);
                            await handleLoadActivityLogs();
                          }}
                          disabled={loadingLogs}
                          className="px-4 py-2 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 text-white rounded-lg font-semibold transition-all flex items-center gap-2"
                        >
                          {loadingLogs ? (
                            <>
                              <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                              <span>Refreshing...</span>
                            </>
                          ) : (
                            <>
                              <FileText className="w-4 h-4" />
                              <span>Refresh</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    {/* Scrollable logs container */}
                    <div className="flex-1 overflow-hidden">
                      {loadingLogs ? (
                        <div className="text-center py-12 sm:py-16 bg-gray-50 rounded-2xl border border-gray-200">
                          <div className="w-12 h-12 border-4 border-green-500 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
                          <p className="text-gray-500 text-base sm:text-lg">Loading activity logs...</p>
                        </div>
                      ) : activityLogs.length === 0 ? (
                        <div className="text-center py-12 sm:py-16 bg-gray-50 rounded-2xl border border-gray-200">
                          <FileText className="w-12 h-12 sm:w-16 sm:h-16 text-gray-300 mx-auto mb-4" />
                          <p className="text-gray-500 text-base sm:text-lg">No activity logs found for registered admins</p>
                        </div>
                      ) : (
                        <>
                          {/* Select All */}
                          <div className="mb-3 p-3 bg-gray-100 rounded-lg flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={selectedLogs.length === activityLogs.length && activityLogs.length > 0}
                              onChange={toggleAllLogs}
                              className="w-4 h-4 text-green-600 border-gray-300 rounded focus:ring-green-500"
                            />
                            <span className="text-sm text-gray-700 font-medium">
                              Select All ({selectedLogs.length} of {activityLogs.length} selected)
                            </span>
                          </div>

                          {/* Scrollable logs - max height with scroll */}
                          <div className="space-y-3 overflow-y-auto pr-2" style={{ maxHeight: '500px' }}>
                            {activityLogs.map((log, index) => {
                              const logKey = log.id || `log-${index}`;
                              return (
                                <div
                                  key={logKey}
                                  className={`bg-gray-50 border-2 rounded-xl p-4 sm:p-5 hover:shadow-md transition-all ${
                                    selectedLogs.includes(logKey) ? 'border-green-500 bg-green-50' : 'border-gray-200'
                                  }`}
                                >
                                  <div className="flex items-start gap-3">
                                    {/* Checkbox */}
                                    <input
                                      type="checkbox"
                                      checked={selectedLogs.includes(logKey)}
                                      onChange={() => toggleLogSelection(logKey)}
                                      className="mt-1 w-4 h-4 text-green-600 border-gray-300 rounded focus:ring-green-500"
                                      onClick={(e) => e.stopPropagation()}
                                    />

                                    {/* Log content */}
                                    <div className="flex-1">
                                      <div className="flex flex-wrap items-center gap-2 sm:gap-3 mb-2">
                                        <span className="text-sm sm:text-base font-bold text-gray-800">
                                          {log.userName || log.email || 'Unknown User'}
                                        </span>
                                        <span
                                          className={`px-2 sm:px-3 py-1 text-xs font-semibold rounded-full ${
                                            log.role === 'super_admin'
                                              ? 'bg-green-100 text-green-700'
                                              : 'bg-blue-100 text-blue-700'
                                          }`}
                                        >
                                          {log.role === 'super_admin' ? 'Super Admin' : log.role || 'Admin'}
                                        </span>
                                      </div>
                                      <p className="text-sm sm:text-base text-gray-700 mb-2">
                                        {log.action || log.activity || 'No description'}
                                      </p>
                                      <p className="text-xs sm:text-sm text-gray-500">
                                        {formatTimestamp(log.timestamp || log.createdAt)}
                                      </p>
                                    </div>

                                    {/* Status badge */}
                                    <div className="flex-shrink-0">
                                      <span
                                        className={`px-3 sm:px-4 py-1.5 sm:py-2 text-xs sm:text-sm rounded-full font-semibold inline-block ${
                                          log.status === 'success'
                                            ? 'bg-green-100 text-green-700'
                                            : log.status === 'error'
                                            ? 'bg-red-100 text-red-700'
                                            : 'bg-gray-100 text-gray-700'
                                        }`}
                                      >
                                        {log.status || 'completed'}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Change Password View */}
                {activeView === 'changePassword' && (
                  <div>
                    <div className="mb-6">
                      <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-2">Change Password</h2>
                      <p className="text-sm sm:text-base text-gray-600">Update your account password</p>
                    </div>

                    <div className="bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200 space-y-4 max-w-2xl">
                      <div>
                        <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                          Current Password <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showCurrentPassword ? 'text' : 'password'}
                            value={passwordData.currentPassword}
                            onChange={(e) => setPasswordData({...passwordData, currentPassword: e.target.value})}
                            className="w-full px-3 sm:px-4 py-2.5 sm:py-3 pr-10 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            placeholder="Enter current password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                          >
                            {showCurrentPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                          New Password <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showNewPassword ? 'text' : 'password'}
                            value={passwordData.newPassword}
                            onChange={(e) => setPasswordData({...passwordData, newPassword: e.target.value})}
                            className="w-full px-3 sm:px-4 py-2.5 sm:py-3 pr-10 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            placeholder="Enter new password (min. 6 characters)"
                          />
                          <button
                            type="button"
                            onClick={() => setShowNewPassword(!showNewPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                          >
                            {showNewPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                          Confirm New Password <span className="text-red-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showConfirmPassword ? 'text' : 'password'}
                            value={passwordData.confirmPassword}
                            onChange={(e) => setPasswordData({...passwordData, confirmPassword: e.target.value})}
                            className="w-full px-3 sm:px-4 py-2.5 sm:py-3 pr-10 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            placeholder="Re-enter new password"
                          />
                          <button
                            type="button"
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                          >
                            {showConfirmPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                          </button>
                        </div>
                      </div>

                      <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 sm:p-4 mt-4">
                        <p className="text-xs sm:text-sm text-blue-800">
                          <strong>Note:</strong> Password must be at least 6 characters long. You will remain logged in after changing your password.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 sm:gap-4 mt-6 sm:mt-8">
                      <button
                        onClick={() => {
                          setPasswordData({ currentPassword: '', newPassword: '', confirmPassword: '' });
                          setActiveView('profile');
                        }}
                        disabled={isSaving}
                        className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl font-semibold transition-all disabled:opacity-50"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={handleChangePassword}
                        disabled={isSaving}
                        className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                      >
                        {isSaving ? (
                          <>
                            <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                            <span>Changing...</span>
                          </>
                        ) : (
                          <span>Change Password</span>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                {/* Create SuperAdmin View */}
                {activeView === 'createAdmin' && (
                  <div>
                    <div className="mb-6">
                      <h2 className="text-xl sm:text-2xl font-bold text-gray-800 mb-2">Create Super Admin</h2>
                      <p className="text-sm sm:text-base text-gray-600">Add a new superadmin to the system</p>
                    </div>

                      <div className="bg-gray-50 rounded-2xl p-4 sm:p-6 border border-gray-200 space-y-4">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                              First Name <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={newAdminData.firstName}
                              onChange={(e) => setNewAdminData({...newAdminData, firstName: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2.5 sm:py-3 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="First name"
                            />
                          </div>
                          <div>
                            <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                              Last Name <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              value={newAdminData.lastName}
                              onChange={(e) => setNewAdminData({...newAdminData, lastName: e.target.value})}
                              className="w-full px-3 sm:px-4 py-2.5 sm:py-3 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                              placeholder="Last name"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                            Email Address <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="email"
                            value={newAdminData.email}
                            onChange={(e) => setNewAdminData({...newAdminData, email: e.target.value})}
                            className="w-full px-3 sm:px-4 py-2.5 sm:py-3 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            placeholder="email@example.com"
                          />
                        </div>

                        <div>
                          <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                            Password <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="password"
                            value={newAdminData.password}
                            onChange={(e) => setNewAdminData({...newAdminData, password: e.target.value})}
                            className="w-full px-3 sm:px-4 py-2.5 sm:py-3 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            placeholder="Password (min. 6 characters)"
                          />
                        </div>

                        <div>
                          <label className="block text-xs sm:text-sm font-semibold text-gray-700 mb-2">
                            Confirm Password <span className="text-red-500">*</span>
                          </label>
                          <input
                            type="password"
                            value={newAdminData.confirmPassword}
                            onChange={(e) => setNewAdminData({...newAdminData, confirmPassword: e.target.value})}
                            className="w-full px-3 sm:px-4 py-2.5 sm:py-3 text-sm border-2 border-gray-300 rounded-xl focus:ring-2 focus:ring-green-400 focus:border-green-400"
                            placeholder="Re-enter password"
                          />
                        </div>

                        <div className="bg-gray-100 border border-gray-300 rounded-xl p-3 sm:p-4 mt-4">
                          <p className="text-xs sm:text-sm text-gray-800">
                            <strong>Note:</strong> The new SuperAdmin will have full system access.
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-col-reverse sm:flex-row justify-end gap-3 sm:gap-4 mt-6">
                        <button
                          onClick={() => {
                            setNewAdminData({ firstName: '', lastName: '', email: '', password: '', confirmPassword: '' });
                            setActiveView('profile');
                          }}
                          disabled={isSaving}
                          className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gray-200 hover:bg-gray-300 text-gray-800 rounded-xl font-semibold transition-all disabled:opacity-50"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={handleCreateAdmin}
                          disabled={isSaving}
                          className="w-full sm:w-auto px-6 sm:px-8 py-3 bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white rounded-xl font-semibold shadow-lg hover:shadow-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {isSaving ? (
                            <>
                              <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                              <span>Creating...</span>
                            </>
                          ) : (
                            <span>Create Super Admin Account</span>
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

export default ProfilePage;