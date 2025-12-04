import React, { useState, useEffect, useCallback } from 'react';
import { Search, Download, Eye, Trash2, Edit, UserCog, RefreshCw, ArrowUpDown, ArrowUp, ArrowDown, CheckCircle, XCircle, AlertCircle, X, FileDown, Key } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Firestore, collection, getDocs, doc, deleteDoc, updateDoc, setDoc, getDoc } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Admin {
  id: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  email: string;
  homeAddress: string;
  mobileNumber: string;
  gender: string;
  role: string;
  status: 'Active' | 'Pending' | 'Rejected';
  password?: string; // Added password field

  street?: string;
  municipality?: string;
  province?: string;
  barangay?: string;
  birthDate?: string;
  birthDay?: string;
  birthMonth?: string;
  birthYear?: string;
  age?: number;
  suffix?: string;
  registrationDate?: string;
  createdAt?: string;
  date?: string;
}

interface AdminManagementProps {
  db: Firestore;
  currentUser?: any;
}

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

// Initialize Firebase Functions
const functions = getFunctions();

const logAdminActivity = async (
  db: Firestore,
  userId: string,
  action: string,
  details?: any
) => {
  try {
    const logsRef = collection(db, 'activityLogs');
    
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

const AdminManagement: React.FC<AdminManagementProps> = ({ db, currentUser }) => {
  const [activeTab, setActiveTab] = useState<'All' | 'Active' | 'Pending' | 'Rejected'>('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [admins, setAdmins] = useState<Admin[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedAdmin, setSelectedAdmin] = useState<Admin | null>(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [adminToDelete, setAdminToDelete] = useState<Admin | null>(null);
  const [adminToUpdate, setAdminToUpdate] = useState<Admin | null>(null);
  const [newStatus, setNewStatus] = useState<'Active' | 'Pending' | 'Rejected'>('Active');
  const [sortColumn, setSortColumn] = useState<'name' | 'barangay' | 'mobile' | 'email' | 'status'>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [selectedAdmins, setSelectedAdmins] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  // Password management states
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [adminToChangePassword, setAdminToChangePassword] = useState<Admin | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);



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

  const formatBirthday = (day: string, month: string, year: string) => {
    if (!day || !month || !year) return '';
    
    const monthNames = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'
    ];
    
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

  const fetchAdmins = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      
      if (!db) {
        throw new Error('Firestore database not initialized');
      }
      
      console.log('Attempting to fetch from admins collection...');
      
      const adminsCollection = collection(db, 'admins');
      const adminSnapshot = await getDocs(adminsCollection);
      
      console.log('Documents found:', adminSnapshot.size);
      
      if (adminSnapshot.empty) {
        console.log('No documents found in admins collection');
        setAdmins([]);
        if (isRefresh) {
          showToast('No administrators found in the database', 'info');
        }
        return;
      }
      
      const adminsList: Admin[] = [];
      adminSnapshot.docs.forEach(doc => {
        const data = doc.data();
        console.log('Document data:', doc.id, data);
        
        // Format mobile number with leading 0
        let mobileNumber = data.mobileNumber ? String(data.mobileNumber) : '';
        if (mobileNumber && !mobileNumber.startsWith('0')) {
          mobileNumber = '0' + mobileNumber;
        }
        
        adminsList.push({
          id: doc.id,
          firstName: data.firstName || '',
          lastName: data.lastName || '',
          middleName: data.middleName || '',
          email: data.email || '',
          homeAddress: data.homeAddress || data.barangay || '',
          mobileNumber: mobileNumber,
          status: data.accountStatus || data.status || 'Pending',
          gender: data.gender || data.sex || '',
          role: data.role || '',
          password: data.password || '',
          
          street: data.street || '',
          municipality: data.municipality || '',
          province: data.province || '',
          barangay: data.barangay || '',
          birthDate: data.birthDate || '',
          birthDay: String(data.birthDay || ''),
          birthMonth: String(data.birthMonth || ''),
          birthYear: String(data.birthYear || ''),
          age: data.age || 0,
          suffix: data.suffix || '',
          
          registrationDate: (() => {
            if (data.registrationCompletedDate) {
              if (data.registrationCompletedDate.toDate) {
                return data.registrationCompletedDate.toDate().toISOString().split('T')[0];
              }
            }
            if (data.registrationDate) {
              if (data.registrationDate.toDate) {
                return data.registrationDate.toDate().toISOString().split('T')[0];
              } else if (typeof data.registrationDate === 'string') {
                return data.registrationDate.split('T')[0];
              }
            } else if (data.createdAt) {
              if (data.createdAt.toDate) {
                return data.createdAt.toDate().toISOString().split('T')[0];
              } else if (typeof data.createdAt === 'string') {
                return data.createdAt.split('T')[0];
              }
            } else if (data.date) {
              return data.date;
            }
            return new Date().toISOString().split('T')[0];
          })(),
        });
      });
      
      console.log('Processed admins:', adminsList);
      setAdmins(adminsList);
      
      if (isRefresh) {
        showToast(`Successfully refreshed ${adminsList.length} administrators`, 'success');
        
        if (currentUser?.uid || currentUser?.id) {
          await logAdminActivity(
            db,
            currentUser.uid || currentUser.id,
            'Refreshed admin list',
            { count: adminsList.length, timestamp: new Date().toISOString() }
          );
        }
      }
    } catch (err: any) {
      console.error('Error fetching admins:', err);
      console.error('Error code:', err.code);
      console.error('Error message:', err.message);
      
      const errorMessage = 'Failed to fetch administrators data';
      setError(errorMessage);
      setAdmins([]);
      showToast(errorMessage, 'error');
    } finally {
      if (isRefresh) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  }, [db, currentUser]);

  // Handle password change modal
  const handleChangePassword = (admin: Admin) => {
    setAdminToChangePassword(admin);
    setNewPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowPasswordModal(true);
  };

  // Confirm password change
  const confirmPasswordChange = async () => {
    if (!adminToChangePassword) return;
  
    // Validation
    if (!newPassword || !confirmPassword) {
      showToast('Please fill in both password fields', 'error');
      return;
    }
  
    if (newPassword !== confirmPassword) {
      showToast('Passwords do not match', 'error');
      return;
    }
  
    if (newPassword.length < 6) {
      showToast('Password must be at least 6 characters long', 'error');
      return;
    }
  
    try {
      // Show loading state (optional)
      // setLoading(true);
  
      // Call the Cloud Function
      const changePassword = httpsCallable(functions, 'changeUserPassword');
      
      const result = await changePassword({
        userId: adminToChangePassword.id,
        newPassword: newPassword
      });
  
      console.log('Cloud Function result:', result.data);
  
      // Update local state to reflect the change
      setAdmins(admins.map(admin => 
        admin.id === adminToChangePassword.id 
          ? { ...admin, password: newPassword }
          : admin
      ));
  
      const adminName = getFullName(adminToChangePassword);
  
      // Close modal and reset state
      setShowPasswordModal(false);
      setAdminToChangePassword(null);
      setNewPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      
      // Show success message
      showToast(`Password successfully changed for ${adminName}`, 'success');
  
    } catch (err: any) {
      console.error('Error changing password:', err);
      
      // Handle specific Firebase error codes
      let errorMessage = 'Failed to change password. Please try again.';
      
      if (err.code === 'functions/unauthenticated') {
        errorMessage = 'You must be logged in to perform this action.';
      } else if (err.code === 'functions/permission-denied') {
        errorMessage = 'Only super admins can change passwords.';
      } else if (err.code === 'functions/invalid-argument') {
        errorMessage = err.message || 'Invalid input provided.';
      } else if (err.code === 'functions/not-found') {
        errorMessage = 'User not found in the system.';
      } else if (err.message) {
        errorMessage = err.message;
      }
      
      showToast(errorMessage, 'error');
    } finally {
      // Hide loading state (optional)
      // setLoading(false);
    }
  };  

  useEffect(() => {
    if (db) {
      fetchAdmins();
    } else {
      setError('Database not provided');
      setLoading(false);
      setAdmins([]);
    }
  }, [fetchAdmins, db]);

  const getFullName = (admin: Admin) => {
    // Construct name as: FirstName MiddleInitial. LastName
    const nameParts = [];
    if (admin.firstName) nameParts.push(admin.firstName);
    if (admin.middleName) {
      // Get only the first letter of middle name and add period
      nameParts.push(admin.middleName.charAt(0).toUpperCase() + '.');
    }
    if (admin.lastName) nameParts.push(admin.lastName);
    
    let fullName = nameParts.length > 0 
      ? nameParts.join(' ').trim()
      : 'Unknown';
    
    if (admin.suffix) {
      fullName = `${fullName} ${admin.suffix}`.trim();
    }
    
    return fullName;
  };

  const handleSort = (column: 'name' | 'barangay' | 'mobile' | 'email' | 'status') => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  const getSortIcon = (column: 'name' | 'barangay' | 'mobile' | 'email' | 'status') => {
    if (sortColumn !== column) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-40" />;
    }
    return sortDirection === 'asc' 
      ? <ArrowUp className="w-3.5 h-3.5" />
      : <ArrowDown className="w-3.5 h-3.5" />;
  };

  const filteredAdmins = admins.filter((admin) => {
    const fullName = getFullName(admin);
    const matchesSearch =
      fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      admin.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      admin.homeAddress.toLowerCase().includes(searchTerm.toLowerCase()) ||
      admin.mobileNumber.toLowerCase().includes(searchTerm.toLowerCase());

    let matchesStatus = true;
    if (activeTab === 'Active') matchesStatus = admin.status === 'Active';
    else if (activeTab === 'Pending') matchesStatus = admin.status === 'Pending';
    else if (activeTab === 'Rejected') matchesStatus = admin.status === 'Rejected';

    return matchesSearch && matchesStatus;
  }).sort((a, b) => {
    let compareA: string | number = '';
    let compareB: string | number = '';

    switch (sortColumn) {
      case 'name':
        compareA = getFullName(a).toLowerCase();
        compareB = getFullName(b).toLowerCase();
        break;
      case 'barangay':
        compareA = (a.barangay || a.homeAddress).toLowerCase();
        compareB = (b.barangay || b.homeAddress).toLowerCase();
        break;
      case 'mobile':
        compareA = a.mobileNumber.toLowerCase();
        compareB = b.mobileNumber.toLowerCase();
        break;
      case 'email':
        compareA = a.email.toLowerCase();
        compareB = b.email.toLowerCase();
        break;
      case 'status':
        compareA = a.status.toLowerCase();
        compareB = b.status.toLowerCase();
        break;
    }

    if (compareA < compareB) return sortDirection === 'asc' ? -1 : 1;
    if (compareA > compareB) return sortDirection === 'asc' ? 1 : -1;
    return 0;
  });

  const statusColor = {
    Active: 'bg-green-100 text-green-800',
    Pending: 'bg-orange-100 text-orange-700',
    Rejected: 'bg-red-100 text-red-700',
  };

  // Bulk Selection Functions
  const toggleAdminSelection = (adminId: string) => {
    setSelectedAdmins(prev =>
      prev.includes(adminId)
        ? prev.filter(id => id !== adminId)
        : [...prev, adminId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedAdmins.length === filteredAdmins.length) {
      setSelectedAdmins([]);
    } else {
      setSelectedAdmins(filteredAdmins.map(admin => admin.id));
    }
  };

  const clearSelections = () => {
    setSelectedAdmins([]);
  };

  const handleBulkDelete = () => {
    if (selectedAdmins.length === 0) {
      showToast('Please select administrators to delete', 'info');
      return;
    }
    setShowBulkDeleteModal(true);
  };

  const confirmBulkDelete = async () => {
    if (selectedAdmins.length === 0) return;

    try {
      const deletePromises = selectedAdmins.map(async (adminId) => {
        const admin = admins.find(a => a.id === adminId);
        if (admin) {
          await deleteDoc(doc(db, 'admins', adminId));
          return admin;
        }
        return null;
      });

      const deletedAdmins = await Promise.all(deletePromises);
      const successfulDeletes = deletedAdmins.filter(a => a !== null);

      setAdmins(prev => prev.filter(a => !selectedAdmins.includes(a.id)));

      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Bulk deleted ${successfulDeletes.length} administrators`,
          {
            deletedAdminIds: selectedAdmins,
            deletedAdmins: successfulDeletes.map(a => ({
              id: a?.id,
              name: a ? getFullName(a) : '',
              email: a?.email,
              role: a?.role,
              status: a?.status
            })),
            timestamp: new Date().toISOString()
          }
        );
      }

      setShowBulkDeleteModal(false);
      setSelectedAdmins([]);
      showToast(`Successfully deleted ${successfulDeletes.length} administrator(s)`, 'success');
    } catch (error) {
      console.error('Error in bulk delete:', error);
      showToast('Failed to delete some administrators. Please try again.', 'error');
    }
  };

  // Clear selections when filters or search changes
  useEffect(() => {
    setSelectedAdmins([]);
  }, [activeTab, searchTerm]);

  // Export Functions
  const handleExportToExcel = async () => {
    const currentData = filteredAdmins.map(admin => ({
      Name: getFullName(admin),
      Email: admin.email,
      Address: admin.homeAddress,
      'Mobile Number': admin.mobileNumber,
      Gender: admin.gender,
      Role: admin.role === 'super_admin' ? 'Super Admin' : 'Admin',
      Status: admin.status
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(currentData);
    XLSX.utils.book_append_sheet(wb, ws, 'Admins');

    const fileName = `${activeTab}_Admins_Data.xlsx`;
    XLSX.writeFile(wb, fileName);
    setShowExportMenu(false);
    
    showToast(`Exported ${currentData.length} administrators to Excel successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported admin data to Excel',
        { 
          count: currentData.length, 
          filter: activeTab,
          fileName,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleExportToCSV = async () => {
    const currentData = filteredAdmins.map(admin => ({
      Name: getFullName(admin),
      Email: admin.email,
      Address: admin.homeAddress,
      'Mobile Number': admin.mobileNumber,
      Gender: admin.gender,
      Role: admin.role === 'super_admin' ? 'Super Admin' : 'Admin',
      Status: admin.status
    }));

    const headers = Object.keys(currentData[0] || {});
    const csvContent = [
      headers.join(','),
      ...currentData.map(row => headers.map(header => `"${row[header as keyof typeof row]}"`).join(','))
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `${activeTab}_Admins_Data_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowExportMenu(false);
    
    showToast(`Exported ${currentData.length} administrators to CSV successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported admin data to CSV',
        { 
          count: currentData.length, 
          filter: activeTab,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleExportSummary = async () => {
    let csvContent = 'Administrator Management Summary Report\n';
    csvContent += `Generated: ${new Date().toLocaleString()}\n\n`;
    
    csvContent += 'Status Distribution\n';
    csvContent += 'Status,Count\n';
    csvContent += `"Active",${admins.filter(a => a.status === 'Active').length}\n`;
    csvContent += `"Pending",${admins.filter(a => a.status === 'Pending').length}\n`;
    csvContent += `"Rejected",${admins.filter(a => a.status === 'Rejected').length}\n`;
    
    csvContent += '\nRole Distribution\n';
    csvContent += 'Role,Count\n';
    csvContent += `"Super Admin",${admins.filter(a => a.role === 'super_admin').length}\n`;
    csvContent += `"Admin",${admins.filter(a => a.role !== 'super_admin').length}\n`;
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `admins_summary_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowExportMenu(false);
    
    showToast('Summary report exported successfully', 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported admin summary report',
        { timestamp: new Date().toISOString() }
      );
    }
  };

  const handleExportToPDF = async () => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    let yOffset = 10;
    
    // Simple Header
    doc.setFontSize(20);
    doc.setTextColor(40, 40, 40);
    doc.setFont('helvetica', 'bold');
    doc.text('RiceCue - Administrator Management Report', pageWidth / 2, yOffset + 5, { align: 'center' });
    
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(100, 100, 100);
    doc.text('Rice Leaf Disease Detection & Monitoring System', pageWidth / 2, yOffset + 12, { align: 'center' });
    
    yOffset += 20;
    
    // Add metadata
    const currentDate = new Date().toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });
    const currentTime = new Date().toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit',
      hour12: true 
    });
    
    doc.setFontSize(9);
    doc.setTextColor(60, 60, 60);
    doc.text(`Generated: ${currentDate} at ${currentTime}`, 14, yOffset + 5);
    doc.text(`Filter: ${activeTab}`, 14, yOffset + 10);
    doc.text(`Total Records: ${filteredAdmins.length}`, 14, yOffset + 15);
    
    // Prepare table data
    const tableData = filteredAdmins.map(admin => [
      getFullName(admin),
      admin.role === 'super_admin' ? 'Super Admin' : 'Admin',
      admin.barangay || admin.homeAddress,
      admin.mobileNumber,
      admin.email,
      admin.status
    ]);
    
    // Add table
    autoTable(doc, {
      head: [['Name', 'Role', 'Barangay', 'Mobile No.', 'Email', 'Status']],
      body: tableData,
      startY: yOffset + 20,
      styles: {
        fontSize: 8,
        cellPadding: 3,
      },
      headStyles: {
        fillColor: [34, 197, 94], // Green color
        textColor: 255,
        fontStyle: 'bold',
      },
      alternateRowStyles: {
        fillColor: [245, 245, 245],
      },
      columnStyles: {
        0: { cellWidth: 35 }, // Name
        1: { cellWidth: 25 }, // Role
        2: { cellWidth: 30 }, // Barangay
        3: { cellWidth: 25 }, // Mobile
        4: { cellWidth: 45 }, // Email
        5: { cellWidth: 20 }, // Status
      },
    });
    
    // Add professional footer to all pages
    const pageCount = doc.getNumberOfPages();
    const pageHeight = doc.internal.pageSize.getHeight();
    const footerDate = new Date();
    const formattedDate = footerDate.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });
    
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      
      // Footer line
      doc.setDrawColor(200, 200, 200);
      doc.line(15, pageHeight - 15, pageWidth - 15, pageHeight - 15);
      
      // Footer text
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.setFont('helvetica', 'normal');
      doc.text('RiceCue - FITS Tayabas City', 15, pageHeight - 10);
      doc.text(
        `Page ${i} of ${pageCount}`,
        pageWidth / 2,
        pageHeight - 10,
        { align: 'center' }
      );
      doc.text(formattedDate, pageWidth - 15, pageHeight - 10, { align: 'right' });
    }
    
    // Save the PDF
    const fileName = `${activeTab}_Admins_Report_${new Date().toISOString().split('T')[0]}.pdf`;
    doc.save(fileName);
    setShowExportMenu(false);
    
    showToast(`Exported ${filteredAdmins.length} administrators to PDF successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported admin data to PDF',
        { 
          count: filteredAdmins.length, 
          filter: activeTab,
          fileName,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleViewAdmin = async (admin: Admin) => {
    setSelectedAdmin(admin);
    setShowViewModal(true);
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        `Viewed admin profile: ${getFullName(admin)}`,
        { 
          viewedAdminId: admin.id,
          viewedAdminEmail: admin.email,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleDeleteAdmin = (admin: Admin) => {
    setAdminToDelete(admin);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!adminToDelete) return;

    try {
      await deleteDoc(doc(db, 'admins', adminToDelete.id));
      setAdmins(admins.filter(admin => admin.id !== adminToDelete.id));
      
      const deletedAdminName = getFullName(adminToDelete);
      
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Deleted admin: ${deletedAdminName}`,
          { 
            deletedAdminId: adminToDelete.id,
            deletedAdminEmail: adminToDelete.email,
            deletedAdminRole: adminToDelete.role,
            timestamp: new Date().toISOString() 
          }
        );
      }
      
      setShowDeleteModal(false);
      setAdminToDelete(null);
      showToast(`${deletedAdminName} has been deleted successfully`, 'success');
    } catch (err) {
      console.error('Error deleting admin:', err);
      showToast('Failed to delete administrator. Please try again.', 'error');
    }
  };

  const handleUpdateStatus = (admin: Admin) => {
    setAdminToUpdate(admin);
    setNewStatus(admin.status);
    setShowStatusModal(true);
  };

  const confirmStatusUpdate = async () => {
    if (!adminToUpdate) return;

    try {
      const previousStatus = adminToUpdate.status;
      
      await updateDoc(doc(db, 'admins', adminToUpdate.id), {
        status: newStatus,
        accountStatus: newStatus
      });
      
      setAdmins(admins.map(admin => 
        admin.id === adminToUpdate.id 
          ? { ...admin, status: newStatus }
          : admin
      ));
      
      const adminName = getFullName(adminToUpdate);
      
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Updated admin status: ${adminName} from ${previousStatus} to ${newStatus}`,
          { 
            updatedAdminId: adminToUpdate.id,
            updatedAdminEmail: adminToUpdate.email,
            previousStatus,
            newStatus,
            timestamp: new Date().toISOString() 
          }
        );
      }
      
      setShowStatusModal(false);
      setAdminToUpdate(null);
      
      let message = '';
      if (newStatus === 'Active') {
        message = `${adminName} can now log in and access the system`;
      } else if (newStatus === 'Rejected') {
        message = `${adminName}'s access has been revoked`;
      } else if (newStatus === 'Pending') {
        message = `${adminName}'s account is now pending approval`;
      }
      
      showToast(message, 'success');
    } catch (err) {
      console.error('Error updating admin status:', err);
      showToast('Failed to update administrator status. Please try again.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 w-full">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <UserCog className="w-5 h-5 sm:w-6 sm:h-6 text-white animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">
                Administrator Management
              </h1>
              <p className="text-sm sm:text-base text-gray-600">
                Loading administrators...
              </p>
            </div>
          </div>
          <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
        </div>

        {/* Centered GIF container */}
        <div className="flex flex-col items-center justify-center min-h-[60vh]">
          <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-1 flex items-center justify-center">
            <img
              src="/RiceCue_GIF.gif"
              alt="RiceCue Loading"
              className="w-32 h-32 object-contain rounded-xl"
            />
          </div>
        </div>
      </div>
    );
  }  

  if (error) {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center justify-center py-12">
            <div className="text-red-500 text-center">
              <div className="mb-4">
                <svg 
                  className="w-16 h-16 mx-auto text-red-400" 
                  fill="none" 
                  stroke="currentColor" 
                  viewBox="0 0 24 24"
                >
                  <path 
                    strokeLinecap="round" 
                    strokeLinejoin="round" 
                    strokeWidth={1.5} 
                    d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" 
                  />
                </svg>
              </div>
              <p className="text-lg font-medium text-gray-900">Error Loading Data</p>
              <p className="text-sm mt-2 text-gray-600 max-w-md">{error}</p>
              <button 
                onClick={() => fetchAdmins()}
                className="mt-6 px-6 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors duration-200 font-medium"
              >
                Try Again
              </button>
            </div>
          </div>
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

      <div className="space-y-6 w-full">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <UserCog className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">
                Administrator Management
              </h1>
              <p className="text-sm sm:text-base text-gray-600">
                Manage system administrators and access permissions
              </p>
            </div>
          </div>
          <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
        </div>

        {/* Filter Tabs and Controls */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">

          {/* Tabs (Left on Desktop, Top on Mobile) */}
          <div className="flex bg-gray-100 rounded-xl p-1.5 overflow-x-auto order-1 sm:order-none w-full sm:w-auto">
            {['All', 'Active', 'Pending', 'Rejected'].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab as 'All' | 'Active' | 'Pending' | 'Rejected')}
                className={`flex-1 sm:flex-none text-center px-2 sm:px-5 py-1.5 sm:py-2 rounded-lg font-medium text-xs sm:text-sm transition-all duration-200 whitespace-nowrap ${
                  activeTab === tab
                    ? 'bg-white shadow text-green-600'
                    : 'text-gray-700 hover:text-green-700 hover:bg-white/70'
                }`}
              >
                {tab} (
                {activeTab === tab
                  ? filteredAdmins.length
                  : admins.filter((a) => {
                      if (tab === 'All') return true;
                      return a.status === tab;
                    }).length}
                )
              </button>
            ))}
          </div>

          {/* Controls */}
          <div className="order-2 sm:order-none flex flex-col sm:flex-row sm:justify-end w-full sm:w-auto gap-3">

            {/* Search + Refresh Row */}
            <div className="flex flex-row items-stretch gap-3 w-full sm:w-auto justify-end">
              {/* Search */}
              <div className="relative flex-1 sm:flex-none sm:w-64">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <input
                  type="text"
                  placeholder="Search name, email, address, or mobile..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 pr-4 py-2 border border-gray-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-green-500 focus:border-green-500 w-full"
                />
              </div>

              {/* Refresh */}
              <button
                onClick={() => fetchAdmins(true)}
                disabled={refreshing}
                className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed text-white px-4 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? '...' : 'Refresh'}
              </button>
            </div>

            {/* All Roles & Export Row */}
            <div className="flex flex-row items-stretch justify-between sm:justify-end w-full gap-3">
              {/* All Roles */}
              {/* Export */}
              <div className="relative">
                <button
                  onClick={() => setShowExportMenu(!showExportMenu)}
                  disabled={filteredAdmins.length === 0}
                  className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 disabled:from-gray-400 disabled:to-gray-500 disabled:cursor-not-allowed text-white px-5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200"
                >
                  <Download className="w-4 h-4" />
                  Export
                </button>
                
                {/* Export Menu Dropdown */}
                {showExportMenu && (
                  <div className="absolute right-0 mt-2 w-64 bg-white rounded-lg shadow-xl border border-gray-200 z-50">
                    <div className="py-2">
                      {/* Export as CSV */}
                      <button
                        onClick={handleExportToCSV}
                        className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                      >
                        <FileDown className="w-4 h-4 text-green-600" />
                        <div>
                          <div className="font-medium">Export Admin Data (CSV)</div>
                          <div className="text-xs text-gray-500">All admin records with details</div>
                        </div>
                      </button>
                      
                      {/* Export as Excel */}
                      <button
                        onClick={handleExportToExcel}
                        className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                      >
                        <FileDown className="w-4 h-4 text-green-600" />
                        <div>
                          <div className="font-medium">Export Data as Excel</div>
                          <div className="text-xs text-gray-500">Download all admin records</div>
                        </div>
                      </button>
                      
                      {/* Export as PDF */}
                      <button
                        onClick={handleExportToPDF}
                        className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                      >
                        <FileDown className="w-4 h-4 text-red-600" />
                        <div>
                          <div className="font-medium">Export Data as PDF</div>
                          <div className="text-xs text-gray-500">Download formatted report</div>
                        </div>
                      </button>
                      
                      {/* Export Summary */}
                      <button
                        onClick={handleExportSummary}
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
            </div>
          </div>
        </div>

        {/* Bulk Actions Bar */}
        {selectedAdmins.length > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-blue-800">
                {selectedAdmins.length} administrator(s) selected
              </span>
              <button
                onClick={clearSelections}
                className="text-xs text-blue-600 hover:text-blue-700 underline"
              >
                Clear selection
              </button>
            </div>
            <div className="flex gap-2">
              <button
                onClick={handleBulkDelete}
                className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                Delete Selected
              </button>
            </div>
          </div>
        )}

        {/* Table */}
        <div className="overflow-x-auto bg-white shadow-md rounded-2xl">
          <table className="w-full min-w-[1400px] text-xs sm:text-sm text-center text-gray-700">
            <thead className="bg-gray-50 text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3 sm:py-4 w-12">
                  <input
                    type="checkbox"
                    checked={selectedAdmins.length === filteredAdmins.length && filteredAdmins.length > 0}
                    onChange={toggleSelectAll}
                    className="w-4 h-4 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500 focus:ring-2"
                  />
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold cursor-pointer hover:bg-gray-100 transition-colors" onClick={() => handleSort('name')}>
                  <span className="inline-flex items-center justify-center gap-1">
                    Name {getSortIcon('name')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold">
                  Role
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold cursor-pointer hover:bg-gray-100 transition-colors" onClick={() => handleSort('barangay')}>
                  <span className="inline-flex items-center justify-center gap-1">
                    Barangay {getSortIcon('barangay')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold cursor-pointer hover:bg-gray-100 transition-colors" onClick={() => handleSort('mobile')}>
                  <span className="inline-flex items-center justify-center gap-1">
                    Mobile No. {getSortIcon('mobile')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold cursor-pointer hover:bg-gray-100 transition-colors" onClick={() => handleSort('email')}>
                  <span className="inline-flex items-center justify-center gap-1">
                    Email {getSortIcon('email')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold cursor-pointer hover:bg-gray-100 transition-colors" onClick={() => handleSort('status')}>
                  <span className="inline-flex items-center justify-center gap-1">
                    Status {getSortIcon('status')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center font-semibold">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-gray-200">
              {filteredAdmins.map((admin) => (
                <tr key={admin.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 sm:py-4">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedAdmins.includes(admin.id)}
                        onChange={() => toggleAdminSelection(admin.id)}
                        className="w-4 h-4 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500 focus:ring-2"
                      />
                    </div>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-left font-semibold text-gray-900">
                    {getFullName(admin)}
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span className={`px-2 sm:px-3 py-1 rounded-full text-[10px] sm:text-xs font-semibold inline-flex flex-col sm:flex-row items-center justify-center leading-tight ${
                      admin.role === 'super_admin' 
                        ? 'bg-green-100 text-green-700' 
                        : 'bg-blue-100 text-blue-700'
                    }`}>
                      {admin.role === 'super_admin' ? (
                        <>
                          <span className="sm:hidden">Super</span>
                          <span className="sm:hidden">Admin</span>
                          <span className="hidden sm:inline">Super Admin</span>
                        </>
                      ) : (
                        'Admin'
                      )}
                    </span>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-gray-700 break-words">
                    {admin.barangay || admin.homeAddress}
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 font-mono text-gray-700">
                    {admin.mobileNumber}
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-blue-600 hover:text-blue-800">
                    <a href={`mailto:${admin.email}`} className="break-all">
                      {admin.email}
                    </a>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${statusColor[admin.status]}`}
                    >
                      {admin.status}
                    </span>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-center flex justify-center gap-2">
                    <button
                      onClick={() => handleViewAdmin(admin)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-blue-300 rounded-md text-[10px] sm:text-xs text-blue-600 hover:bg-blue-50 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>View</span>
                    </button>

                    <button
                      onClick={() => handleUpdateStatus(admin)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-green-300 rounded-md text-[10px] sm:text-xs text-green-600 hover:bg-green-50 transition-colors"
                    >
                      <Edit className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>Edit</span>
                    </button>

                    <button
                      onClick={() => handleDeleteAdmin(admin)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-red-300 rounded-md text-[10px] sm:text-xs text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredAdmins.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="py-8 text-gray-400">
                    <div className="flex flex-col items-center justify-center text-center h-full">
                      <UserCog className="w-12 h-12 text-gray-300 mb-2" />
                      <p className="text-lg">No administrators found</p>
                      <p className="text-sm">Try adjusting your search or filter criteria</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Summary Stats */}
        <div className={`grid grid-cols-2 md:grid-cols-4 gap-4`}>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-blue-600">{admins.length}</div>
            <div className="text-xs text-gray-600">Total Admins</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-green-600">
              {admins.filter(a => a.status === 'Active').length}
            </div>
            <div className="text-xs text-gray-600">Active</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-orange-600">
              {admins.filter(a => a.status === 'Pending').length}
            </div>
            <div className="text-xs text-gray-600">Pending</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-red-600">
              {admins.filter(a => a.status === 'Rejected').length}
            </div>
            <div className="text-xs text-gray-600">Rejected</div>
          </div>
        </div>

        {/* Bulk Delete Confirmation Modal */}
        {showBulkDeleteModal && selectedAdmins.length > 0 && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Multiple Administrators</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete{' '}
                  <strong className="text-red-600">{selectedAdmins.length}</strong>{' '}
                  selected administrator(s)? This action cannot be undone.
                </p>
                {selectedAdmins.length <= 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="font-medium text-gray-700 mb-2">Administrators to be deleted:</p>
                    <ul className="space-y-1 text-left">
                      {selectedAdmins.map(adminId => {
                        const admin = admins.find(a => a.id === adminId);
                        return admin ? (
                          <li key={adminId} className="text-gray-600">
                            • {getFullName(admin)} - {admin.role === 'super_admin' ? 'Super Admin' : 'Admin'} - {admin.status}
                          </li>
                        ) : null;
                      })}
                    </ul>
                  </div>
                )}
                {selectedAdmins.length > 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="text-gray-600">
                      {selectedAdmins.length} administrators will be permanently deleted.
                    </p>
                  </div>
                )}
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => { setShowBulkDeleteModal(false); }}
                  className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmBulkDelete}
                  className="flex-1 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors font-medium"
                >
                  Delete All
                </button>
              </div>
            </div>
          </div>
        )}

        {/* View Admin Modal */}
        {showViewModal && selectedAdmin && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl shadow-xl p-6 max-w-lg w-full mx-4 relative max-h-[90vh] overflow-y-auto">
              <button 
                onClick={() => setShowViewModal(false)}
                className="absolute top-3 right-3 text-gray-400 hover:text-gray-600 text-lg"
              >
                ✕
              </button>

              <div className="flex items-center gap-4 border-b pb-4">
                <div className="w-20 h-20 flex items-center justify-center bg-blue-100 rounded-full border-2 border-blue-200 text-blue-600 text-lg font-bold">
                  {selectedAdmin.firstName?.charAt(0)}{selectedAdmin.lastName?.charAt(0)}
                </div>

                <div className="flex-1">
                  <h2 className="text-lg font-bold text-gray-800">{getFullName(selectedAdmin)}</h2>
                  {(selectedAdmin.gender || selectedAdmin.age) && (
                    <p className="text-gray-500 text-sm">
                      {selectedAdmin.gender ? selectedAdmin.gender : ""}
                      {selectedAdmin.age ? ` • ${selectedAdmin.age} yrs` : ""}
                    </p>
                  )}
                  <div className="flex gap-2 mt-2">
                    <span className={`inline-block px-2 py-1 rounded-full text-xs font-semibold ${statusColor[selectedAdmin.status]}`}>
                      {selectedAdmin.status}
                    </span>
                    <span className={`inline-flex flex-col sm:flex-row items-center justify-center px-2 py-1 rounded-full text-xs font-semibold leading-tight ${
                      selectedAdmin.role === 'super_admin' 
                        ? 'bg-green-100 text-green-700' 
                        : 'bg-blue-100 text-blue-700'
                    }`}>
                      {selectedAdmin.role === 'super_admin' ? (
                        <>
                          <span className="sm:hidden text-[9px]">Super</span>
                          <span className="sm:hidden text-[9px]">Admin</span>
                          <span className="hidden sm:inline">Super Admin</span>
                        </>
                      ) : (
                        'Admin'
                      )}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-2 text-sm">
                {(selectedAdmin.birthDay && selectedAdmin.birthMonth && selectedAdmin.birthYear) ? (
                  <div>
                    <label className="text-gray-500 text-xs">Birthday</label>
                    <p className="text-gray-800">
                      {formatBirthday(selectedAdmin.birthDay, selectedAdmin.birthMonth, selectedAdmin.birthYear)}
                    </p>
                  </div>
                ) : selectedAdmin.birthDate ? (
                  <div>
                    <label className="text-gray-500 text-xs">Birthday</label>
                    <p className="text-gray-800">
                      {formatDate(selectedAdmin.birthDate)}
                    </p>
                  </div>
                ) : null}

                {selectedAdmin.email && (
                  <div>
                    <label className="text-gray-500 text-xs">Email</label>
                    <p className="text-blue-600 break-all">{selectedAdmin.email}</p>
                  </div>
                )}

                {selectedAdmin.mobileNumber && (
                  <div>
                    <label className="text-gray-500 text-xs">Mobile Number</label>
                    <p className="font-mono text-gray-800">{selectedAdmin.mobileNumber}</p>
                  </div>
                )}
              </div>

              <div className="mt-4 border-t pt-3 text-sm text-gray-700">
                <label className="text-gray-500 text-xs">Address</label>
                <p>{selectedAdmin.street && `${selectedAdmin.street}, `}{selectedAdmin.barangay || selectedAdmin.homeAddress}</p>
                {(selectedAdmin.municipality || selectedAdmin.province) && (
                  <p>{selectedAdmin.municipality}{selectedAdmin.municipality && selectedAdmin.province && ', '}{selectedAdmin.province}</p>
                )}
              </div>

              <div className="mt-4 border-t pt-3 text-xs text-gray-600">
                {selectedAdmin.registrationDate && (
                  <p><span className="font-medium">Registration Date:</span> {formatDate(selectedAdmin.registrationDate)}</p>
                )}
                <p><span className="font-medium">System ID:</span> <span className="break-all">{selectedAdmin.id}</span></p>
              </div>

              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowViewModal(false)}
                  className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm font-medium"
                >
                  Close
                </button>
                <button
                  onClick={() => {
                    setShowViewModal(false);
                    handleUpdateStatus(selectedAdmin);
                  }}
                  className="flex-1 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 text-sm font-medium"
                >
                  Update Status
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {showDeleteModal && adminToDelete && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Administrator</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete <strong>{getFullName(adminToDelete)}</strong>? 
                  This action cannot be undone.
                </p>
                
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteModal(false);
                      setAdminToDelete(null);
                    }}
                    className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmDelete}
                    className="flex-1 px-4 py-2 bg-red-500 text-white rounded-lg hover:bg-red-600 transition-colors"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Password Change Modal */}
        {showPasswordModal && adminToChangePassword && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 sm:p-8 max-w-md w-full mx-4 shadow-2xl">
              <div className="text-center mb-6">
                <div className="w-16 h-16 bg-gradient-to-br from-blue-500 to-blue-600 rounded-full flex items-center justify-center mx-auto mb-4 shadow-lg">
                  <Key className="w-8 h-8 text-white" />
                </div>
                
                <h2 className="text-2xl font-bold text-gray-800 mb-2">Change Password</h2>
                <p className="text-gray-600">
                  Update password for <span className="font-semibold text-gray-800">{getFullName(adminToChangePassword)}</span>
                </p>
              </div>
              
              <div className="space-y-4 mb-6">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    New Password
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all"
                    placeholder="Enter new password"
                    autoFocus
                  />
                </div>
                
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Confirm Password
                  </label>
                  <input
                    type={showPassword ? "text" : "password"}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-all"
                    placeholder="Confirm new password"
                  />
                </div>
                
                <div className="flex items-center pt-2">
                  <input
                    type="checkbox"
                    id="showPassword"
                    checked={showPassword}
                    onChange={(e) => setShowPassword(e.target.checked)}
                    className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 focus:ring-2"
                  />
                  <label htmlFor="showPassword" className="ml-2 text-sm text-gray-700 cursor-pointer select-none">
                    Show passwords
                  </label>
                </div>
                
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                  <p className="text-xs text-blue-800">
                    <strong>Password Requirements:</strong><br/>
                    • Minimum 6 characters<br/>
                    • Passwords must match
                  </p>
                </div>
              </div>
              
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowPasswordModal(false);
                    setAdminToChangePassword(null);
                    setNewPassword('');
                    setConfirmPassword('');
                    setShowPassword(false);
                  }}
                  className="flex-1 px-4 py-2.5 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors font-medium"
                >
                  Cancel
                </button>
                <button
                  onClick={confirmPasswordChange}
                  className="flex-1 px-4 py-2.5 bg-gradient-to-r from-blue-500 to-blue-600 text-white rounded-lg hover:from-blue-600 hover:to-blue-700 transition-all font-medium shadow-md hover:shadow-lg"
                >
                  Change Password
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Status Update Modal */}
        {showStatusModal && adminToUpdate && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Edit className="w-8 h-8 text-blue-600" />
                </div>
                
                <h2 className="text-xl font-bold text-gray-800 mb-2">Update Status</h2>
                <p className="text-gray-600 mb-4">
                  Update the status for <strong>{getFullName(adminToUpdate)}</strong>
                </p>
                
                <div className="mb-6">
                  <label className="block text-sm font-medium text-gray-600 mb-2">Select Status</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as 'Active' | 'Pending' | 'Rejected')}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  >
                    <option value="Active">Active - Can log in</option>
                    <option value="Pending">Pending - Awaiting approval</option>
                    <option value="Rejected">Rejected - Access denied</option>
                  </select>
                </div>
                
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowStatusModal(false);
                      setAdminToUpdate(null);
                    }}
                    className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmStatusUpdate}
                    className="flex-1 px-4 py-2 bg-blue-500 text-white rounded-lg hover:bg-blue-600 transition-colors"
                  >
                    Update
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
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
    </>
  );
};

export default AdminManagement;