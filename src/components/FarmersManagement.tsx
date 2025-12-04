import React, { useState, useEffect, useCallback } from 'react';
import { Search, Download, Eye, Trash2, Edit, Users, RefreshCw, ArrowUpDown, ArrowUp, ArrowDown, CheckCircle, XCircle, AlertCircle, X, FileDown } from 'lucide-react';
import * as XLSX from 'xlsx';
import { Firestore, collection, getDocs, doc, deleteDoc, updateDoc, setDoc, getDoc } from 'firebase/firestore';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Farmer {
  id: string;
  name: string;
  address: string;
  fullAddress?: string;
  date: string;
  status: 'approved' | 'pending' | 'rejected';
  email?: string;
  mobileNumber?: string;
  farmersIdNumber?: string;
  
  age?: number;
  sex?: string;
  suffix?: string;
  landSize?: string;
  numberOfFields?: string;
  municipality?: string;
  province?: string;
  street?: string;
  farmersIdImageUrl?: string;
  
  birthDay?: string;
  birthMonth?: string;
  birthYear?: string;
  birthDate?: string;
}

interface FarmersManagementProps {
  db: Firestore;
  currentUser?: any;
}

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

const DISPLAY_STATUS = {
  approved: 'Active',
  pending: 'Pending',
  rejected: 'Rejected',
} as const;

const statusColor: Record<'approved' | 'pending' | 'rejected', string> = {
  approved: 'bg-green-100 text-green-800',
  pending: 'bg-orange-100 text-orange-700',
  rejected: 'bg-red-100 text-red-700',
};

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

const FarmersManagement: React.FC<FarmersManagementProps> = ({ db, currentUser }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeTab, setActiveTab] = useState<'All' | 'Active' | 'Pending' | 'Rejected'>('All');
  const [farmers, setFarmers] = useState<Farmer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedFarmer, setSelectedFarmer] = useState<Farmer | null>(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [showImageModal, setShowImageModal] = useState(false);
  const [farmerToDelete, setFarmerToDelete] = useState<Farmer | null>(null);
  const [farmerToUpdate, setFarmerToUpdate] = useState<Farmer | null>(null);
  const [newStatus, setNewStatus] = useState<'approved' | 'pending' | 'rejected'>('pending');
  const [sortColumn, setSortColumn] = useState<'name' | 'age' | 'barangay' | 'mobile' | 'status'>('name');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [selectedFarmers, setSelectedFarmers] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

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

  const fetchFarmers = useCallback(async (isRefresh = false) => {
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
      
      console.log('Attempting to fetch from users collection...');
      
      const usersCollection = collection(db, 'users');
      const userSnapshot = await getDocs(usersCollection);
      
      console.log('Documents found:', userSnapshot.size);
      
      if (userSnapshot.empty) {
        console.log('No documents found in users collection');
        setFarmers([]);
        if (isRefresh) {
          showToast('No farmers found in the database', 'info');
        }
        return;
      }
      
      const farmersList: Farmer[] = [];
      userSnapshot.docs.forEach(doc => {
        const data = doc.data();
        console.log('Document data:', doc.id, data);
        
        // Construct name as: FirstName MiddleInitial. LastName
        const nameParts = [];
        if (data.firstName) nameParts.push(data.firstName);
        if (data.middleName) {
          // Get only the first letter of middle name and add period
          nameParts.push(data.middleName.charAt(0).toUpperCase() + '.');
        }
        if (data.lastName) nameParts.push(data.lastName);
        
        let fullName = nameParts.length > 0 
          ? nameParts.join(' ').trim()
          : data.name || 'Unknown';
        
        if (data.suffix) {
          fullName = `${fullName} ${data.suffix}`.trim();
        }
        
        const address = data.barangay || data.fullAddress || data.address || '';
        let mobileNumber = data.mobileNumber ? data.mobileNumber.toString() : '';
        // Add leading 0 if not present
        if (mobileNumber && !mobileNumber.startsWith('0')) {
          mobileNumber = '0' + mobileNumber;
        }
        
        let registrationDate = '';
        if (data.registrationCompletedDate) {
          if (data.registrationCompletedDate.toDate) {
            registrationDate = data.registrationCompletedDate.toDate().toISOString().split('T')[0];
          } else if (typeof data.registrationCompletedDate === 'string') {
            registrationDate = data.registrationCompletedDate.split('T')[0];
          }
        } else if (data.createdAt) {
          if (data.createdAt.toDate) {
            registrationDate = data.createdAt.toDate().toISOString().split('T')[0];
          } else if (typeof data.createdAt === 'string') {
            registrationDate = data.createdAt.split('T')[0];
          }
        } else if (data.date) {
          registrationDate = data.date;
        } else {
          registrationDate = new Date().toISOString().split('T')[0];
        }
        
        const rawStatus = (data.status || 'pending').toLowerCase();
        const status = ['approved', 'pending', 'rejected'].includes(rawStatus)
        ? (rawStatus as 'approved' | 'pending' | 'rejected')
        : 'pending';

        farmersList.push({
          id: doc.id,
          name: fullName,
          address: address,
          fullAddress: data.fullAddress || '',
          date: registrationDate,
          status: status,
          email: data.email || '',
          mobileNumber: mobileNumber,
          farmersIdNumber: data.farmersIdNumber || '',
          age: data.age || 0,
          sex: data.sex || '',
          suffix: data.suffix || '',
          landSize: data.landSize || '',
          numberOfFields: data.numberOfFields || '',
          municipality: data.municipality || '',
          province: data.province || '',
          street: data.street || '',
          farmersIdImageUrl: data.farmersIdImageUrl || '',
          birthDay: data.birthDay || '',
          birthMonth: data.birthMonth || '',
          birthYear: data.birthYear || '',
          birthDate: data.birthDate || '',
        });
      });
      
      console.log('Processed farmers:', farmersList);
      setFarmers(farmersList);
      
      if (isRefresh) {
        showToast(`Successfully refreshed ${farmersList.length} farmers`, 'success');
        
        if (currentUser?.uid || currentUser?.id) {
          await logAdminActivity(
            db,
            currentUser.uid || currentUser.id,
            'Refreshed farmers list',
            { count: farmersList.length, timestamp: new Date().toISOString() }
          );
        }
      }
    } catch (err: any) {
      console.error('Error fetching farmers:', err);
      console.error('Error code:', err.code);
      console.error('Error message:', err.message);
      
      const errorMessage = 'Failed to fetch farmers data';
      setError(errorMessage);
      setFarmers([]);
      showToast(errorMessage, 'error');
    } finally {
      if (isRefresh) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  }, [db, currentUser]);

  useEffect(() => {
    if (db) {
      fetchFarmers();
    } else {
      setError('Database not provided');
      setLoading(false);
      setFarmers([]);
    }
  }, [fetchFarmers, db]);

  const formatDate = (date: string) => {
    if (!date) return '';
    const d = new Date(date);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  const formatFarmersId = (id: string) => {
    if (!id) return 'N/A';
    
    const cleanId = id.replace(/[^0-9]/g, '');
    
    if (cleanId.length < 15) return id;
    
    return `${cleanId.slice(0, 2)}-${cleanId.slice(2, 4)}-${cleanId.slice(4, 6)}-${cleanId.slice(6, 9)}-${cleanId.slice(9, 15)}`;
  };

  const handleSort = (column: 'name' | 'age' | 'barangay' | 'mobile' | 'status') => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  const getSortIcon = (column: 'name' | 'age' | 'barangay' | 'mobile' | 'status') => {
    if (sortColumn !== column) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-40" />;
    }
    return sortDirection === 'asc' 
      ? <ArrowUp className="w-3.5 h-3.5" />
      : <ArrowDown className="w-3.5 h-3.5" />;
  };

  const filteredFarmers = farmers.filter((farmer) => {
    const matchesSearch =
      farmer.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      farmer.address.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (farmer.email && farmer.email.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (farmer.mobileNumber && farmer.mobileNumber.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (farmer.farmersIdNumber && farmer.farmersIdNumber.toLowerCase().includes(searchTerm.toLowerCase()));

    if (activeTab === 'All') return matchesSearch;
    if (activeTab === 'Active') return matchesSearch && farmer.status === 'approved';
    if (activeTab === 'Pending') return matchesSearch && farmer.status === 'pending';
    if (activeTab === 'Rejected') return matchesSearch && farmer.status === 'rejected';
    return false;
  }).sort((a, b) => {
    let compareA: string | number = '';
    let compareB: string | number = '';

    switch (sortColumn) {
      case 'name':
        compareA = a.name.toLowerCase();
        compareB = b.name.toLowerCase();
        break;
      case 'age':
        compareA = a.age || 0;
        compareB = b.age || 0;
        break;
      case 'barangay':
        compareA = a.address.toLowerCase();
        compareB = b.address.toLowerCase();
        break;
      case 'mobile':
        compareA = (a.mobileNumber || '').toLowerCase();
        compareB = (b.mobileNumber || '').toLowerCase();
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



  // Bulk Selection Functions
  const toggleFarmerSelection = (farmerId: string) => {
    setSelectedFarmers(prev =>
      prev.includes(farmerId)
        ? prev.filter(id => id !== farmerId)
        : [...prev, farmerId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedFarmers.length === filteredFarmers.length) {
      setSelectedFarmers([]);
    } else {
      setSelectedFarmers(filteredFarmers.map(farmer => farmer.id));
    }
  };

  const clearSelections = () => {
    setSelectedFarmers([]);
  };

  const handleBulkDelete = () => {
    if (selectedFarmers.length === 0) {
      showToast('Please select farmers to delete', 'info');
      return;
    }
    setShowBulkDeleteModal(true);
  };

  const confirmBulkDelete = async () => {
    if (selectedFarmers.length === 0) return;

    try {
      const deletePromises = selectedFarmers.map(async (farmerId) => {
        const farmer = farmers.find(f => f.id === farmerId);
        if (farmer) {
          await deleteDoc(doc(db, 'users', farmerId));
          return farmer;
        }
        return null;
      });

      const deletedFarmers = await Promise.all(deletePromises);
      const successfulDeletes = deletedFarmers.filter(f => f !== null);

      setFarmers(prev => prev.filter(f => !selectedFarmers.includes(f.id)));

      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Bulk deleted ${successfulDeletes.length} farmers`,
          {
            deletedFarmerIds: selectedFarmers,
            deletedFarmers: successfulDeletes.map(f => ({
              id: f?.id,
              name: f?.name,
              email: f?.email,
              status: f?.status
            })),
            timestamp: new Date().toISOString()
          }
        );
      }

      setShowBulkDeleteModal(false);
      setSelectedFarmers([]);
      showToast(`Successfully deleted ${successfulDeletes.length} farmer(s)`, 'success');
    } catch (error) {
      console.error('Error in bulk delete:', error);
      showToast('Failed to delete some farmers. Please try again.', 'error');
    }
  };

  // Clear selections when filters or search changes
  useEffect(() => {
    setSelectedFarmers([]);
  }, [activeTab, searchTerm]);

  // Export Functions
  const handleExportToExcel = async () => {
    const currentData = filteredFarmers.map(farmer => ({
      Name: farmer.name,
      Age: farmer.age || '',
      Gender: farmer.sex || '',
      "Farmer's ID": formatFarmersId(farmer.farmersIdNumber || ''),
      'Mobile Number': farmer.mobileNumber || '',
      Email: farmer.email || '',
      Street: farmer.street || '',
      Barangay: farmer.address,
      Municipality: farmer.municipality || '',
      Province: farmer.province || '',
      'Full Address': farmer.fullAddress || '',
      'Land Size': farmer.landSize || '',
      'Number of Fields': farmer.numberOfFields || '',
      'Registration Date': formatDate(farmer.date),
      Status: DISPLAY_STATUS[farmer.status]
    }));

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(currentData);
    XLSX.utils.book_append_sheet(wb, ws, 'Farmers');

    const fileName = `${activeTab}_Farmers_Data.xlsx`;
    XLSX.writeFile(wb, fileName);
    setShowExportMenu(false);
    
    showToast(`Exported ${currentData.length} farmers to Excel successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported farmers data to Excel',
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
    const currentData = filteredFarmers.map(farmer => ({
      Name: farmer.name,
      Age: farmer.age || '',
      Gender: farmer.sex || '',
      "Farmer's ID": formatFarmersId(farmer.farmersIdNumber || ''),
      'Mobile Number': farmer.mobileNumber || '',
      Email: farmer.email || '',
      Street: farmer.street || '',
      Barangay: farmer.address,
      Municipality: farmer.municipality || '',
      Province: farmer.province || '',
      'Full Address': farmer.fullAddress || '',
      'Land Size': farmer.landSize || '',
      'Number of Fields': farmer.numberOfFields || '',
      'Registration Date': formatDate(farmer.date),
      Status: DISPLAY_STATUS[farmer.status]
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
    link.setAttribute('download', `${activeTab}_Farmers_Data_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowExportMenu(false);
    
    showToast(`Exported ${currentData.length} farmers to CSV successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported farmers data to CSV',
        { 
          count: currentData.length, 
          filter: activeTab,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleExportSummary = async () => {
    let csvContent = 'Farmers Management Summary Report\n';
    csvContent += `Generated: ${new Date().toLocaleString()}\n\n`;
    
    csvContent += 'Status Distribution\n';
    csvContent += 'Status,Count\n';
    csvContent += `"Active",${farmers.filter(f => f.status === 'approved').length}\n`;
    csvContent += `"Pending",${farmers.filter(f => f.status === 'pending').length}\n`;
    csvContent += `"Rejected",${farmers.filter(f => f.status === 'rejected').length}\n`;
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `farmers_summary_${new Date().toISOString().split('T')[0]}.csv`);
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
        'Exported farmers summary report',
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
    doc.text('RiceCue - Farmer Management Report', pageWidth / 2, yOffset + 5, { align: 'center' });
    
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
    doc.text(`Total Records: ${filteredFarmers.length}`, 14, yOffset + 15);
    
    // Prepare table data
    const tableData = filteredFarmers.map(farmer => [
      farmer.name,
      farmer.age || 'N/A',
      farmer.address,
      farmer.mobileNumber || 'N/A',
      farmer.landSize ? `${farmer.landSize} ha` : 'N/A',
      DISPLAY_STATUS[farmer.status]
    ]);
    
    // Add table
    autoTable(doc, {
      head: [['Name', 'Age', 'Barangay', 'Mobile No.', 'Land Size', 'Status']],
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
        0: { cellWidth: 45 }, // Name
        1: { cellWidth: 15 }, // Age
        2: { cellWidth: 40 }, // Barangay
        3: { cellWidth: 30 }, // Mobile
        4: { cellWidth: 25 }, // Land Size
        5: { cellWidth: 25 }, // Status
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
    const fileName = `${activeTab}_Farmers_Report_${new Date().toISOString().split('T')[0]}.pdf`;
    doc.save(fileName);
    setShowExportMenu(false);
    
    showToast(`Exported ${filteredFarmers.length} farmers to PDF successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported farmers data to PDF',
        { 
          count: filteredFarmers.length, 
          filter: activeTab,
          fileName,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleViewFarmer = async (farmer: Farmer) => {
    setSelectedFarmer(farmer);
    setShowViewModal(true);
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        `Viewed farmer profile: ${farmer.name}`,
        { 
          viewedFarmerId: farmer.id,
          viewedFarmerEmail: farmer.email,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleDeleteFarmer = (farmer: Farmer) => {
    setFarmerToDelete(farmer);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!farmerToDelete) return;

    try {
      if (db) {
        await deleteDoc(doc(db, 'users', farmerToDelete.id));
      }
      setFarmers(farmers.filter(farmer => farmer.id !== farmerToDelete.id));
      
      const deletedFarmerName = farmerToDelete.name;
      
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Deleted farmer: ${deletedFarmerName}`,
          { 
            deletedFarmerId: farmerToDelete.id,
            deletedFarmerEmail: farmerToDelete.email,
            deletedFarmerIdNumber: farmerToDelete.farmersIdNumber,
            timestamp: new Date().toISOString() 
          }
        );
      }
      
      setShowDeleteModal(false);
      setFarmerToDelete(null);
      showToast(`${deletedFarmerName} has been deleted successfully`, 'success');
    } catch (err) {
      console.error('Error deleting farmer:', err);
      showToast('Failed to delete farmer. Please try again.', 'error');
    }
  };

  const handleUpdateStatus = (farmer: Farmer) => {
    setFarmerToUpdate(farmer);
    setNewStatus(farmer.status);
    setShowStatusModal(true);
  };

  const confirmStatusUpdate = async () => {
    if (!farmerToUpdate) return;

    try {
      const previousStatus = farmerToUpdate.status;
      
      if (db) {
        await updateDoc(doc(db, 'users', farmerToUpdate.id), {
          status: newStatus
        });
      }
      
      setFarmers(farmers.map(farmer => 
        farmer.id === farmerToUpdate.id 
          ? { ...farmer, status: newStatus }
          : farmer
      ));
      
      const farmerName = farmerToUpdate.name;
      
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Updated farmer status: ${farmerName} from ${DISPLAY_STATUS[previousStatus]} to ${DISPLAY_STATUS[newStatus]}`,
          { 
            updatedFarmerId: farmerToUpdate.id,
            updatedFarmerEmail: farmerToUpdate.email,
            previousStatus: DISPLAY_STATUS[previousStatus],
            newStatus: DISPLAY_STATUS[newStatus],
            timestamp: new Date().toISOString() 
          }
        );
      }
      
      setShowStatusModal(false);
      setFarmerToUpdate(null);

      let message = '';
      if (newStatus === 'approved') {
        message = `${farmerName} can now log in and access the system`;
      } else if (newStatus === 'rejected') {
        message = `${farmerName}'s access has been revoked`;
      } else if (newStatus === 'pending') {
        message = `${farmerName}'s account is now pending approval`;
      }
      
      showToast(message, 'success');
    } catch (err) {
      console.error('Error updating farmer status:', err);
      showToast('Failed to update farmer status. Please try again.', 'error');
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 w-full">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <Users className="w-5 h-5 sm:w-6 sm:h-6 text-white animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">
                Farmer Management
              </h1>
              <p className="text-sm sm:text-base text-gray-600">
                Loading farmers...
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
      <div className="space-y-6 w-full">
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
                onClick={() => fetchFarmers()}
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
              <Users className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Farmer Management</h1>
              <p className="text-sm sm:text-base text-gray-600">Manage farmer registrations and applications</p>
            </div>
          </div>
          <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
        </div>

        {/* Filter Tabs and Controls */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 flex flex-col sm:flex-row flex-wrap sm:items-center sm:justify-between gap-4">
          {/* Filter Tabs */}
          <div className="order-1 sm:order-none flex bg-gray-100 rounded-xl p-1.5 overflow-x-auto w-full sm:w-auto">
            {['All', 'Active', 'Pending', 'Rejected'].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab as 'All' | 'Active' | 'Pending' | 'Rejected')}
                className={`flex-1 sm:flex-none text-center px-2 sm:px-5 py-1.5 sm:py-2 rounded-lg font-medium text-xs sm:text-sm transition-all duration-200 ${
                  activeTab === tab
                    ? 'bg-white shadow text-green-600'
                    : 'text-gray-700 hover:text-green-700 hover:bg-white/70'
                }`}
              >
                {tab} (
                {activeTab === tab
                  ? filteredFarmers.length
                  : tab === 'All' 
                    ? farmers.length 
                    : tab === 'Active'
                      ? farmers.filter(f => f.status === 'approved').length
                      : tab === 'Pending'
                        ? farmers.filter(f => f.status === 'pending').length
                        : farmers.filter(f => f.status === 'rejected').length}
                )
              </button>
            ))}
          </div>

          {/* Controls */}
          <div className="order-2 sm:order-none flex flex-row flex-wrap items-stretch gap-3 w-full sm:w-auto">
            {/* Search Bar */}
            <div className="relative flex-1 min-w-[150px]">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
              <input
                type="text"
                placeholder="Search name, barangay, ID, mobile..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10 pr-4 py-2 border border-gray-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-green-500 focus:border-green-500 w-full sm:w-64"
              />
            </div>

            {/* Refresh Button */}
            <button
              onClick={() => fetchFarmers(true)}
              disabled={refreshing}
              className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed text-white px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
              {refreshing ? 'Refreshing...' : 'Refresh'}
            </button>

            {/* Export Button with Dropdown */}
            <div className="relative">
              <button
                onClick={() => setShowExportMenu(!showExportMenu)}
                disabled={filteredFarmers.length === 0}
                className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 disabled:from-gray-400 disabled:to-gray-500 disabled:cursor-not-allowed text-white px-5 sm:px-6 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200"
              >
                <Download className="w-4 h-4" />
                Export
              </button>

              {/* Export Menu Dropdown */}
              {showExportMenu && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-lg shadow-xl border border-gray-200 z-50">
                  <div className="py-2">
                    <button
                      onClick={handleExportToCSV}
                      className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                    >
                      <FileDown className="w-4 h-4 text-green-600" />
                      <div>
                        <div className="font-medium">Export Farmers Data (CSV)</div>
                        <div className="text-xs text-gray-500">All farmer records with details</div>
                      </div>
                    </button>

                    <button
                      onClick={handleExportToExcel}
                      className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                    >
                      <FileDown className="w-4 h-4 text-green-600" />
                      <div>
                        <div className="font-medium">Export Data as Excel</div>
                        <div className="text-xs text-gray-500">Download all farmer records</div>
                      </div>
                    </button>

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

                    <button
                      onClick={handleExportSummary}
                      className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                    >
                      <FileDown className="w-4 h-4 text-blue-600" />
                      <div>
                        <div className="font-medium">Export Summary (CSV)</div>
                        <div className="text-xs text-gray-500">Statistics & farmer counts</div>
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>


        {/* Bulk Actions Bar */}
        {selectedFarmers.length > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-blue-800">
                {selectedFarmers.length} farmer(s) selected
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
          <table className="w-full min-w-[1300px] text-xs sm:text-sm text-center text-gray-700">
            <thead className="bg-gray-50 text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3 sm:py-4 w-12">
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      checked={filteredFarmers.length > 0 && selectedFarmers.length === filteredFarmers.length}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500 focus:ring-2"
                    />
                  </div>
                </th>
                <th 
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('name')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Name {getSortIcon('name')}
                  </span>
                </th>
                <th 
                  className="px-3 sm:px-4 py-3 sm:py-4 w-20 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('age')}
                >
                  <span className="flex items-center justify-center gap-1">
                    Age {getSortIcon('age')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4">
                  <span className="inline-flex items-center justify-center gap-1">
                    Farm Details
                  </span>
                </th>
                <th 
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('barangay')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Barangay {getSortIcon('barangay')}
                  </span>
                </th>
                <th 
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('mobile')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Mobile No. {getSortIcon('mobile')}
                  </span>
                </th>
                <th 
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('status')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Status {getSortIcon('status')}
                  </span>
                </th>
                <th className="px-4 sm:px-6 py-3 sm:py-4 text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredFarmers.map((farmer) => (
                <tr key={farmer.id} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 sm:py-4">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedFarmers.includes(farmer.id)}
                        onChange={() => toggleFarmerSelection(farmer.id)}
                        className="w-4 h-4 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500 focus:ring-2"
                      />
                    </div>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-left font-semibold text-gray-900">{farmer.name}</td>
                  <td className="px-3 sm:px-4 py-3 sm:py-4 text-center text-gray-700">{farmer.age || 'N/A'}</td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-gray-700">
                    <div className="flex items-center justify-center gap-2">
                      {farmer.landSize && (
                        <span>{farmer.landSize} ha</span>
                      )}
                      {farmer.landSize && farmer.numberOfFields && (
                        <span className="text-gray-400">•</span>
                      )}
                      {farmer.numberOfFields && (
                        <span>{farmer.numberOfFields} {farmer.numberOfFields === '1' ? 'field' : 'fields'}</span>
                      )}
                      {!farmer.landSize && !farmer.numberOfFields && 'N/A'}
                    </div>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-gray-700 break-words">{farmer.address}</td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 font-mono text-gray-700">{farmer.mobileNumber}</td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span className={`px-3 py-1 rounded-full text-xs font-semibold ${statusColor[farmer.status]}`}>
                      {DISPLAY_STATUS[farmer.status]}
                    </span>
                  </td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-center flex justify-center gap-2">
                    {/* View Button */}
                    <button
                      onClick={() => handleViewFarmer(farmer)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-blue-300 rounded-md text-[10px] sm:text-xs text-blue-600 hover:bg-blue-50 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>View</span>
                    </button>

                    {/* Edit Button */}
                    <button
                      onClick={() => handleUpdateStatus(farmer)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-green-300 rounded-md text-[10px] sm:text-xs text-green-600 hover:bg-green-50 transition-colors"
                    >
                      <Edit className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>Edit</span>
                    </button>

                    {/* Delete Button */}
                    <button
                      onClick={() => handleDeleteFarmer(farmer)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-red-300 rounded-md text-[10px] sm:text-xs text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
              {filteredFarmers.length === 0 && !loading && (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-gray-400">
                    <div className="flex flex-col items-center">
                      <Users className="w-12 h-12 text-gray-300 mb-2" />
                      <p className="text-lg">No farmers found</p>
                      <p className="text-sm">Try adjusting your search or filter criteria</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Summary Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-blue-600">{farmers.length}</div>
            <div className="text-xs text-gray-600">Total Farmers</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-green-600">{farmers.filter(f => f.status === 'approved').length}</div>
            <div className="text-xs text-gray-600">Active</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-orange-600">{farmers.filter(f => f.status === 'pending').length}</div>
            <div className="text-xs text-gray-600">Pending</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-red-600">{farmers.filter(f => f.status === 'rejected').length}</div>
            <div className="text-xs text-gray-600">Rejected</div>
          </div>
        </div>

        {/* Bulk Delete Confirmation Modal */}
        {showBulkDeleteModal && selectedFarmers.length > 0 && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Multiple Farmers</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete{' '}
                  <strong className="text-red-600">{selectedFarmers.length}</strong>{' '}
                  selected farmer(s)? This action cannot be undone.
                </p>
                {selectedFarmers.length <= 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="font-medium text-gray-700 mb-2">Farmers to be deleted:</p>
                    <ul className="space-y-1 text-left">
                      {selectedFarmers.map(farmerId => {
                        const farmer = farmers.find(f => f.id === farmerId);
                        return farmer ? (
                          <li key={farmerId} className="text-gray-600">
                            • {farmer.name} - {farmer.status}
                          </li>
                        ) : null;
                      })}
                    </ul>
                  </div>
                )}
                {selectedFarmers.length > 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="text-gray-600">
                      {selectedFarmers.length} farmers will be permanently deleted.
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

        {/* View Farmer Modal */}
        {showViewModal && selectedFarmer && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-2xl shadow-xl p-6 max-w-lg w-full mx-4 relative">

              {/* Close Button */}
              <button 
                onClick={() => setShowViewModal(false)}
                className="absolute top-3 right-3 text-gray-400 hover:text-gray-600 text-lg"
              >
                ✕
              </button>

              {/* Top Section with ID Photo & Basic Info */}
              <div className="flex items-center gap-4 border-b pb-4">
                {selectedFarmer.farmersIdImageUrl ? (
                  <div 
                    className="cursor-pointer" 
                    onClick={() => setShowImageModal(true)}
                    title="Click to view full image"
                  >
                    <img
                      src={selectedFarmer.farmersIdImageUrl}
                      alt="Farmer's ID"
                      className="w-32 h-20 object-cover rounded-md border border-gray-300 shadow-sm hover:shadow-md transition-shadow"
                    />
                  </div>
                ) : (
                  <div className="w-32 h-20 flex items-center justify-center bg-gray-200 rounded-md border border-gray-300 text-gray-500 text-sm font-medium">
                    No ID Available
                  </div>
                )}

                <div className="flex-1">
                  <h2 className="text-lg font-bold text-gray-800">{selectedFarmer.name}</h2>
                  {selectedFarmer.sex && (
                    <p className="text-gray-500 text-sm">
                      {selectedFarmer.sex}{selectedFarmer.age ? ` • ${selectedFarmer.age} yrs` : ""}
                    </p>
                  )}
                  <span className={`mt-2 inline-block px-2 py-1 rounded-full text-xs font-semibold ${statusColor[selectedFarmer.status]}`}>
                    {DISPLAY_STATUS[selectedFarmer.status]}
                  </span>
                </div>
              </div>

              {/* Personal & Contact Info */}
              <div className="mt-4 grid grid-cols-1 gap-2 text-sm">
                {/* Birthday - Fixed Implementation */}
                {(selectedFarmer.birthDay && selectedFarmer.birthMonth && selectedFarmer.birthYear) ? (
                  <div>
                    <label className="text-gray-500 text-xs">Birthday</label>
                    <p className="text-gray-800">
                      {formatBirthday(selectedFarmer.birthDay, selectedFarmer.birthMonth, selectedFarmer.birthYear)}
                    </p>
                  </div>
                ) : selectedFarmer.birthDate ? (
                  <div>
                    <label className="text-gray-500 text-xs">Birthday</label>
                    <p className="text-gray-800">
                      {formatDate(selectedFarmer.birthDate)}
                    </p>
                  </div>
                ) : null}

                {selectedFarmer.email && (
                  <div>
                    <label className="text-gray-500 text-xs">Email</label>
                    <p className="text-blue-600 break-all">{selectedFarmer.email}</p>
                  </div>
                )}

                {selectedFarmer.mobileNumber && (
                  <div>
                    <label className="text-gray-500 text-xs">Mobile Number</label>
                    <p className="font-mono text-gray-800">{selectedFarmer.mobileNumber}</p>
                  </div>
                )}

                {selectedFarmer.farmersIdNumber && (
                  <div>
                    <label className="text-gray-500 text-xs">Farmer's ID</label>
                    <p className="font-mono text-gray-800">{formatFarmersId(selectedFarmer.farmersIdNumber)}</p>
                  </div>
                )}
              </div>

              {/* Address */}
              <div className="mt-4 border-t pt-3 text-sm text-gray-700">
                <label className="text-gray-500 text-xs">Address</label>
                <p>{selectedFarmer.street && `${selectedFarmer.street}, `}{selectedFarmer.address}</p>
                <p>{selectedFarmer.municipality}, {selectedFarmer.province}</p>
              </div>

              {/* Farm Info */}
              {(selectedFarmer.landSize || selectedFarmer.numberOfFields) && (
                <div className="mt-4 border-t pt-3 text-sm text-gray-700">
                  <label className="text-gray-500 text-xs">Farm Information</label>
                  {selectedFarmer.landSize && <p>Land Size: {selectedFarmer.landSize} hectares</p>}
                  {selectedFarmer.numberOfFields && <p>Fields: {selectedFarmer.numberOfFields}</p>}
                </div>
              )}

              {/* Registration Info */}
              <div className="mt-4 border-t pt-3 text-xs text-gray-600">
                <p><span className="font-medium">Registration Date:</span> {formatDate(selectedFarmer.date)}</p>
                <p><span className="font-medium">System ID:</span> <span className="break-all">{selectedFarmer.id}</span></p>
              </div>

              {/* Footer Actions */}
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
                    handleUpdateStatus(selectedFarmer);
                  }}
                  className="flex-1 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 text-sm font-medium"
                >
                  Update Status
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete Confirmation Modal */}
        {showDeleteModal && farmerToDelete && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Farmer</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete <strong>{farmerToDelete.name}</strong>? 
                  This action cannot be undone.
                </p>
                
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteModal(false);
                      setFarmerToDelete(null);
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

        {/* Status Update Modal */}
        {showStatusModal && farmerToUpdate && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Edit className="w-8 h-8 text-blue-600" />
                </div>
                
                <h2 className="text-xl font-bold text-gray-800 mb-2">Update Status</h2>
                <p className="text-gray-600 mb-4">
                  Update the status for <strong>{farmerToUpdate.name}</strong>
                </p>
                
                <div className="mb-6">
                  <label className="block text-sm font-medium text-gray-600 mb-2">Select Status</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value as 'approved' | 'pending' | 'rejected')}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                  >
                    <option value="approved">Active - Can log in</option>
                    <option value="pending">Pending - Awaiting approval</option>
                    <option value="rejected">Rejected - Access denied</option>
                  </select>
                </div>
                
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowStatusModal(false);
                      setFarmerToUpdate(null);
                    }}
                    className="flex-1 px-4 py-2 bg-gray-200 text-gray-800 rounded-lg hover:bg-gray-300 transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    onClick={confirmStatusUpdate}
                    className="flex-1 px-4 py-2 bg-green-500 text-white rounded-lg hover:bg-green-600 transition-colors"
                  >
                    Update
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Full Size Image Modal */}
        {showImageModal && selectedFarmer && selectedFarmer.farmersIdImageUrl && (
          <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-50">
            <div className="relative max-w-4xl max-h-[90vh] mx-4">
              <button 
                onClick={() => setShowImageModal(false)}
                className="absolute -top-10 right-0 text-white hover:text-gray-300 text-2xl z-10"
              >
                ✕
              </button>
              <img
                src={selectedFarmer.farmersIdImageUrl}
                alt="Farmer's ID - Full View"
                className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl"
              />
              <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-50 text-white p-3 rounded-b-lg">
                <p className="text-sm">{selectedFarmer.name} - Farmer's ID</p>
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

export default FarmersManagement;