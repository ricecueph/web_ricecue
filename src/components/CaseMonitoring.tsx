import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Search, Download, Eye, Trash2, Calendar, X, Image as ImageIcon,
  RefreshCw, ArrowUpDown, ArrowUp, ArrowDown, CheckCircle, XCircle, AlertCircle,
  Filter, ChevronDown, ChevronUp, FileDown
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { Firestore, collectionGroup, getDocs, deleteDoc, doc, query, setDoc, getDoc, collection } from 'firebase/firestore';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface CaseData {
  id: string;
  diseaseName: string;
  severity: string;
  treatment: string;
  location: string;
  dateScanned: number;
  status: string;
  farmerName: string;
  farmerId: string;
  barangay: string | null;
  municipality: string | null;
  province: string | null;
  fullAddress: string | null;
  damagePercentage: string;
  mobileNumber: string | null;
  paddyLocation: string | null;
  firebaseImageUrl: string | null;
  scanId: string | null;
  latitude: number | null;
  longitude: number | null;
  gpsAccuracy: number | null;
  locationEnabled: boolean | null;
  historyIndex: number | null;
  parentDocId: string;
}

interface CaseMonitoringProps {
  db: Firestore;
  currentUser?: any;
}

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface FilterState {
  startDate: string;
  endDate: string;
  selectedDiseases: string[];
  selectedBarangays: string[];
  selectedSeverity: string[];
}

// Mapbox API Key
const MAPBOX_ACCESS_TOKEN = 'pk.eyJ1IjoicmljZWN1ZS10YXlhYmFzIiwiYSI6ImNtaWNqaG5nazFqMWwybW9zb3lpd3VhcHgifQ.DCrDX-CodWRnbAIwAdZCSQ';

// Reverse geocoding function using Mapbox
const reverseGeocode = async (lat: number, lng: number): Promise<string> => {
  try {
    const response = await fetch(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${MAPBOX_ACCESS_TOKEN}&types=locality,place,neighborhood`
    );
    
    if (!response.ok) {
      throw new Error('Geocoding failed');
    }
    
    const data = await response.json();
    
    if (data.features && data.features.length > 0) {
      // Try to find the most specific location (neighborhood, locality, or place)
      const feature = data.features[0];
      const barangay = feature.text || feature.place_name || 'Unknown Location';
      return barangay;
    }
    
    return 'Location unavailable';
  } catch (error) {
    console.error('Reverse geocoding error:', error);
    return 'Location unavailable';
  }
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

const CaseMonitoring: React.FC<CaseMonitoringProps> = ({ db, currentUser }) => {
  // Standard state declarations
  const [activeFilter, setActiveFilter] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [caseData, setCaseData] = useState<CaseData[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [geocodingProgress, setGeocodingProgress] = useState(0);
  const [selectedCase, setSelectedCase] = useState<CaseData | null>(null);
  const [showViewModal, setShowViewModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showImageModal, setShowImageModal] = useState(false);
  const [caseToDelete, setCaseToDelete] = useState<CaseData | null>(null);
  const [imageLoading, setImageLoading] = useState(true);
  const [imageError, setImageError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sortColumn, setSortColumn] = useState<'farmer' | 'disease' | 'severity' | 'location' | 'date' | 'status'>('date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);

  // New state variables for bulk selection and deletion
  const [selectedCases, setSelectedCases] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);

  // Filter state
  const [filters, setFilters] = useState<FilterState>({
    startDate: '',
    endDate: '',
    selectedDiseases: [],
    selectedBarangays: [],
    selectedSeverity: []
  });

  // Toast utility functions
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

  // Cache for reverse geocoding to avoid duplicate API calls
  const geocodingCache = useRef<Map<string, string>>(new Map());

  const fetchCases = useCallback(async (isRefresh = false) => {
    try {
      if (isRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);
      console.log('Fetching cases from Firestore...');
      
      const scansQuery = query(collectionGroup(db, 'scans'));
      const snapshot = await getDocs(scansQuery);
      
      console.log('Total documents found:', snapshot.size);
      
      if (snapshot.empty) {
        console.warn('No scan documents found in the scans collection');
        setCaseData([]);
        if (isRefresh) {
          showToast('No cases found in the database', 'info');
        }
        return;
      }

      // First pass: process basic data without geocoding
      const basicCases: CaseData[] = snapshot.docs.map((docSnapshot) => {
        const data = docSnapshot.data();
        
        const pathSegments = docSnapshot.ref.path.split('/');
        const parentDocId = pathSegments[pathSegments.length - 3];
        
        let dateScannedValue = Date.now();
        if (data.datescanned) {
          if (typeof data.datescanned.toMillis === 'function') {
            dateScannedValue = data.datescanned.toMillis();
          } else if (typeof data.datescanned === 'number') {
            dateScannedValue = data.datescanned;
          }
        } else if (data.dateScanned) {
          if (typeof data.dateScanned === 'number') {
            dateScannedValue = data.dateScanned;
          }
        }
        
        const locationName = data.barangay || 'Unknown';
        
        const imageUrl = data.firebaseImageUrl || 
                        data.imageUrl || 
                        data.imageurl || 
                        data.imageURL || 
                        data.scanImageUrl || 
                        data.photoUrl || 
                        null;
        
        return {
          id: docSnapshot.id,
          diseaseName: data.diseaseName || 'Unknown',
          severity: data.severity || 'unknown',
          treatment: data.treatment || 'No treatment specified',
          location: locationName,
          dateScanned: dateScannedValue,
          status: data.status || 'pending',
          farmerName: data.farmerName || 'Unknown',
          farmerId: data.farmerId || parentDocId,
          barangay: locationName,
          municipality: data.municipality || null,
          province: data.province || null,
          fullAddress: data.fullAddress || null,
          damagePercentage: data.damagePercentage || data.treesCount || '',
          mobileNumber: data.mobileNumber || null,
          paddyLocation: data.paddyLocation || null,
          firebaseImageUrl: imageUrl,
          scanId: data.scanId || null,
          latitude: data.latitude || null,
          longitude: data.longitude || null,
          gpsAccuracy: data.gpsAccuracy || null,
          locationEnabled: data.locationEnabled || null,
          historyIndex: data.historyIndex || null,
          parentDocId: parentDocId,
        };
      });

      // Set basic data immediately for faster initial render
      basicCases.sort((a, b) => b.dateScanned - a.dateScanned);
      setCaseData(basicCases);
      console.log('Processed basic cases:', basicCases.length);

      // Second pass: geocode only unique coordinates in batches
      const uniqueCoordinates = new Map<string, { lat: number; lng: number; cases: CaseData[] }>();
      
      basicCases.forEach(caseItem => {
        if (caseItem.latitude && caseItem.longitude) {
          const key = `${caseItem.latitude.toFixed(4)},${caseItem.longitude.toFixed(4)}`;
          if (!uniqueCoordinates.has(key)) {
            uniqueCoordinates.set(key, {
              lat: caseItem.latitude,
              lng: caseItem.longitude,
              cases: []
            });
          }
          uniqueCoordinates.get(key)!.cases.push(caseItem);
        }
      });

      // Batch geocoding with rate limiting
      const geocodeBatch = async (coordinates: Array<{ key: string; lat: number; lng: number }>) => {
        const results = new Map<string, string>();
        
        for (let i = 0; i < coordinates.length; i++) {
          const { key, lat, lng } = coordinates[i];
          
          // Check cache first
          if (geocodingCache.current.has(key)) {
            results.set(key, geocodingCache.current.get(key)!);
            continue;
          }

          try {
            const locationName = await reverseGeocode(lat, lng);
            results.set(key, locationName);
            geocodingCache.current.set(key, locationName);
            
            // Rate limiting: wait 100ms between requests
            if (i < coordinates.length - 1) {
              await new Promise(resolve => setTimeout(resolve, 100));
            }
          } catch (error) {
            console.error('Reverse geocoding failed for coordinates:', lat, lng, error);
            results.set(key, `Lat: ${lat.toFixed(4)}, Long: ${lng.toFixed(4)}`);
          }
        }
        
        return results;
      };

      // Process geocoding in batches of 10
      const coordinateArray = Array.from(uniqueCoordinates.entries()).map(([key, data]) => ({
        key,
        lat: data.lat,
        lng: data.lng
      }));

      const batchSize = 10;
      const geocodingResults = new Map<string, string>();
      
      const totalBatches = Math.ceil(coordinateArray.length / batchSize);
      
      for (let i = 0; i < coordinateArray.length; i += batchSize) {
        const batch = coordinateArray.slice(i, i + batchSize);
        const batchResults = await geocodeBatch(batch);
        batchResults.forEach((value, key) => geocodingResults.set(key, value));
        
        // Update progress
        const currentBatch = Math.floor(i / batchSize) + 1;
        setGeocodingProgress(Math.round((currentBatch / totalBatches) * 100));
        
        // Update UI progressively
        const updatedCases = basicCases.map(caseItem => {
          if (caseItem.latitude && caseItem.longitude) {
            const key = `${caseItem.latitude.toFixed(4)},${caseItem.longitude.toFixed(4)}`;
            const geocodedName = geocodingResults.get(key);
            if (geocodedName) {
              return { 
                ...caseItem, 
                location: geocodedName,
                barangay: geocodedName
              };
            }
          }
          return caseItem;
        });
        
        setCaseData(updatedCases);
      }
      
      // Set loading to false when geocoding is complete
      setLoading(false);
      
      if (isRefresh) {
        const nonHealthyCount = basicCases.filter(c => (c.status || '').toLowerCase().trim() !== 'healthy').length;
        showToast(`Successfully refreshed ${nonHealthyCount} cases`, 'success');
        
        if (currentUser?.uid || currentUser?.id) {
          await logAdminActivity(
            db,
            currentUser.uid || currentUser.id,
            'Refreshed case monitoring list',
            { count: nonHealthyCount, timestamp: new Date().toISOString() }
          );
        }
      }
    } catch (error) {
      console.error('Error fetching cases:', error);
      const errorMessage = `Error loading cases: ${error instanceof Error ? error.message : 'Unknown error'}`;
      setError(errorMessage);
      setCaseData([]);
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
      fetchCases();
    } else {
      setError('Database not provided');
      setLoading(false);
      setCaseData([]);
    }
  }, [db, fetchCases]);

  // Filter cases based on current filters
  const getFilteredCases = (): CaseData[] => {
    return caseData.filter(caseItem => {
      // Exclude healthy cases
      if (caseItem.status.toLowerCase().trim() === 'healthy') {
        return false;
      }
      // Date filter
      if (filters.startDate) {
        const startDate = new Date(filters.startDate).getTime();
        if (caseItem.dateScanned < startDate) return false;
      }
      
      if (filters.endDate) {
        const endDate = new Date(filters.endDate).setHours(23, 59, 59, 999);
        if (caseItem.dateScanned > endDate) return false;
      }
      
      // Disease filter
      if (filters.selectedDiseases.length > 0 && !filters.selectedDiseases.includes(caseItem.diseaseName)) {
        return false;
      }
      
      // Barangay filter
      if (filters.selectedBarangays.length > 0 && !filters.selectedBarangays.includes(caseItem.barangay || '')) {
        return false;
      }
      
      // Severity filter
      if (filters.selectedSeverity.length > 0 && !filters.selectedSeverity.includes(caseItem.severity)) {
        return false;
      }
      
      // Active filter (top tabs) - handle both "archived" and "archive"
      if (activeFilter !== 'All') {
        const itemStatus = caseItem.status.toLowerCase().trim();
        const filterStatus = activeFilter.toLowerCase().trim();
        
        // Handle archived/archive as the same status
        if (filterStatus === 'archived' || filterStatus === 'archive') {
          if (itemStatus !== 'archived' && itemStatus !== 'archive') {
            return false;
          }
        } else if (itemStatus !== filterStatus) {
          return false;
        }
      }
      
      // Search term
      if (searchTerm && !(
        caseItem.diseaseName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        caseItem.location.toLowerCase().includes(searchTerm.toLowerCase()) ||
        caseItem.farmerName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        caseItem.severity.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (caseItem.barangay && caseItem.barangay.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (caseItem.municipality && caseItem.municipality.toLowerCase().includes(searchTerm.toLowerCase())) ||
        (caseItem.province && caseItem.province.toLowerCase().includes(searchTerm.toLowerCase()))
      )) {
        return false;
      }
      
      return true;
    });
  };

  const filteredData = getFilteredCases();

  // Get unique values for filter options
  const getUniqueValues = (key: keyof CaseData): string[] => {
    const values = caseData
      .filter(caseItem => caseItem.status.toLowerCase().trim() !== 'healthy')
      .map(caseItem => caseItem[key] as string)
      .filter(Boolean);
    return Array.from(new Set(values)).sort();
  };

  const uniqueDiseases = getUniqueValues('diseaseName');
  const uniqueBarangays = getUniqueValues('barangay');
  const uniqueSeverity = ['mild', 'moderate', 'severe'];

  // Toggle filter selection
  const toggleFilter = (filterKey: keyof FilterState, value: string) => {
    setFilters(prev => {
      const currentArray = prev[filterKey] as string[];
      const newArray = currentArray.includes(value)
        ? currentArray.filter(v => v !== value)
        : [...currentArray, value];
      return { ...prev, [filterKey]: newArray };
    });
  };

  // Clear all filters
  const clearAllFilters = () => {
    setFilters({
      startDate: '',
      endDate: '',
      selectedDiseases: [],
      selectedBarangays: [],
      selectedSeverity: []
    });
  };

  // Check if any filters are active
  const hasActiveFilters = () => {
    return filters.startDate !== '' || 
           filters.endDate !== '' || 
           filters.selectedDiseases.length > 0 ||
           filters.selectedBarangays.length > 0 ||
           filters.selectedSeverity.length > 0;
  };

    // Bulk Selection Helper Functions
    const toggleCaseSelection = (caseId: string) => {
      setSelectedCases(prev =>
        prev.includes(caseId)
          ? prev.filter(id => id !== caseId)
          : [...prev, caseId]
      );
    };
  
    const toggleSelectAll = () => {
      if (selectedCases.length === sortedData.length) {
        setSelectedCases([]);
      } else {
        setSelectedCases(sortedData.map(item => item.id));
      }
    };
  
    const clearSelections = () => {
      setSelectedCases([]);
    };
  
    const handleBulkDelete = () => {
      if (selectedCases.length === 0) {
        showToast('Please select cases to delete', 'info');
        return;
      }
      setShowBulkDeleteModal(true);
    };
  
    const confirmBulkDelete = async () => {
      if (selectedCases.length === 0) return;
  
      try {
        const deletePromises = selectedCases.map(async (caseId) => {
          const caseItem = caseData.find(c => c.id === caseId);
          if (caseItem) {
            await deleteDoc(doc(db, 'users', caseItem.parentDocId, 'scans', caseId));
            return caseItem;
          }
          return null;
        });
  
        const deletedCases = await Promise.all(deletePromises);
        const successfulDeletes = deletedCases.filter(c => c !== null);
  
        // Update local state
        setCaseData(prev => prev.filter(c => !selectedCases.includes(c.id)));
  
        // Log admin activity
        if (currentUser?.uid || currentUser?.id) {
          await logAdminActivity(
            db,
            currentUser.uid || currentUser.id,
            `Bulk deleted ${successfulDeletes.length} cases`,
            {
              deletedCaseIds: selectedCases,
              deletedCases: successfulDeletes.map(c => ({
                id: c?.id,
                diseaseName: c?.diseaseName,
                farmerName: c?.farmerName,
                severity: c?.severity
              })),
              timestamp: new Date().toISOString()
            }
          );
        }
  
        setShowBulkDeleteModal(false);
        setSelectedCases([]);
        showToast(`Successfully deleted ${successfulDeletes.length} case(s)`, 'success');
      } catch (error) {
        console.error('Error in bulk delete:', error);
        showToast('Failed to delete some cases. Please try again.', 'error');
      }
    };
  
    // Clear selections when filters, search term, or active tab changes
    useEffect(() => {
      setSelectedCases([]);
    }, [activeFilter, searchTerm, filters]);  

  const handleDeleteCase = (caseItem: CaseData) => {
    setCaseToDelete(caseItem);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!caseToDelete) return;

    try {
      await deleteDoc(doc(db, 'users', caseToDelete.parentDocId, 'scans', caseToDelete.id));
      setCaseData(caseData.filter(c => c.id !== caseToDelete.id));
      
      const deletedCaseName = `${caseToDelete.diseaseName} case for ${formatFarmerName(caseToDelete.farmerName)}`;
      
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Deleted case: ${deletedCaseName}`,
          { 
            deletedCaseId: caseToDelete.id,
            diseaseName: caseToDelete.diseaseName,
            farmerName: caseToDelete.farmerName,
            farmerId: caseToDelete.farmerId,
            severity: caseToDelete.severity,
            dateScanned: formatDate(caseToDelete.dateScanned),
            timestamp: new Date().toISOString() 
          }
        );
      }
      
      setShowDeleteModal(false);
      setCaseToDelete(null);
      showToast(`Case for ${formatFarmerName(caseToDelete.farmerName)} has been deleted successfully`, 'success');
    } catch (error) {
      console.error('Error deleting case:', error);
      showToast('Failed to delete case. Please try again.', 'error');
    }
  };

  const handleView = async (caseItem: CaseData) => {
    console.log('Viewing case with image URL:', caseItem.firebaseImageUrl);
    setSelectedCase(caseItem);
    setShowViewModal(true);
    setImageLoading(true);
    setImageError(false);
    
    if (currentUser?.uid || currentUser?.id) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        `Viewed case: ${caseItem.diseaseName} - ${formatFarmerName(caseItem.farmerName)}`,
        { 
          viewedCaseId: caseItem.id,
          diseaseName: caseItem.diseaseName,
          farmerName: caseItem.farmerName,
          severity: caseItem.severity,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  const handleSort = (column: 'farmer' | 'disease' | 'severity' | 'location' | 'date' | 'status') => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(column);
      setSortDirection('asc');
    }
  };

  const getSortIcon = (column: 'farmer' | 'disease' | 'severity' | 'location' | 'date' | 'status') => {
    if (sortColumn !== column) {
      return <ArrowUpDown className="w-3.5 h-3.5 opacity-40" />;
    }
    return sortDirection === 'asc' 
      ? <ArrowUp className="w-3.5 h-3.5" />
      : <ArrowDown className="w-3.5 h-3.5" />;
  };

  const filterOptions = ['All', 'pending', 'treated', 'archived'];

  const getSeverityColor = (severity: string) => {
    const sev = severity.toLowerCase();
    switch (sev) {
      case 'severe':
      case 'high':
        return 'bg-red-100 text-red-800';
      case 'moderate':
      case 'medium':
        return 'bg-orange-100 text-orange-800';
      case 'mild':
      case 'low':
      case 'unknown':
        return 'bg-yellow-100 text-yellow-800';
      default:
        return 'bg-green-100 text-green-800';
    }
  };

  const getStatusColor = (status: string) => {
    const stat = status.toLowerCase().trim();
    switch (stat) {
      case 'pending':
        return 'bg-orange-50 text-[#F7A36B] border border-[#F7A36B]';
      case 'treated':
        return 'bg-green-50 text-[#A8D386] border border-[#A8D386]';
      case 'archived':
      case 'archive':
        return 'bg-gray-100 text-[#4B5563] border border-[#9CA3AF]';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const formatDate = (timestamp: number) => {
    const d = new Date(timestamp);
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  };

  const getStatusLabel = (status: string) => {
    return status.charAt(0).toUpperCase() + status.slice(1).toLowerCase();
  };

  const formatFarmerName = (name: string) => {
    if (name.includes(',')) {
      const parts = name.split(',').map(part => part.trim());
      return parts.length === 2 ? `${parts[1]} ${parts[0]}` : name;
    }
    return name;
  };

  // Sort filtered data
  const sortedData = [...filteredData].sort((a, b) => {
    let compareA: string | number = '';
    let compareB: string | number = '';

    switch (sortColumn) {
      case 'farmer':
        compareA = a.farmerName.toLowerCase();
        compareB = b.farmerName.toLowerCase();
        break;
      case 'disease':
        compareA = a.diseaseName.toLowerCase();
        compareB = b.diseaseName.toLowerCase();
        break;
      case 'severity':
        compareA = a.severity.toLowerCase();
        compareB = b.severity.toLowerCase();
        break;
      case 'location':
        compareA = (a.barangay || '').toLowerCase();
        compareB = (b.barangay || '').toLowerCase();
        break;
      case 'date':
        compareA = a.dateScanned;
        compareB = b.dateScanned;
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

  // Download as CSV
  const downloadCSV = () => {
    // Filter out Healthy scans - only export disease cases
    const diseaseData = sortedData.filter(item => item.diseaseName !== 'Healthy');
    
    const currentDate = new Date();
    const formattedDate = currentDate.toLocaleDateString('en-US', { 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });
    const formattedTime = currentDate.toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit',
      hour12: true 
    });
    
    // Professional CSV with metadata header
    let csvContent = '"RiceCue - Case Monitoring Report"\n';
    csvContent += `"Generated:","${formattedDate} at ${formattedTime}"\n`;
    csvContent += `"Total Disease Cases:","${diseaseData.length}"\n`;
    csvContent += `"Filter Applied:","${activeFilter}"\n`;
    csvContent += '\n';
    
    const exportData = diseaseData.map(item => ({
      'Farmer Name': formatFarmerName(item.farmerName),
      'Disease': item.diseaseName,
      'Severity': item.severity,
      'Location (GPS-based)': item.barangay || 'N/A',
      'Municipality': item.municipality || 'N/A',
      'Province': item.province || 'N/A',
      'Date Scanned': formatDate(item.dateScanned),
      'Status': item.status,
      'Extent of Damage': `${item.damagePercentage}%`,
      'Treatment': item.treatment,
      'Mobile Number': item.mobileNumber || 'N/A',
      'Latitude': item.latitude || 'N/A',
      'Longitude': item.longitude || 'N/A',
    }));
    
    const headers = Object.keys(exportData[0] || {});
    csvContent += headers.map(h => `"${h}"`).join(',') + '\n';
    csvContent += exportData.map(row => headers.map(header => `"${row[header as keyof typeof row]}"`).join(',')).join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `case_monitoring_data_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowDownloadMenu(false);
    
    showToast(`Exported ${exportData.length} cases to CSV successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported case monitoring data to CSV',
        { 
          count: exportData.length, 
          filter: activeFilter,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  // Download as Excel
  const downloadExcel = () => {
    const exportData = sortedData.map(item => ({
      'Farmer Name': formatFarmerName(item.farmerName),
      'Disease': item.diseaseName,
      'Severity': item.severity,
      'Location (GPS-based)': item.barangay || 'N/A',
      'Municipality': item.municipality || 'N/A',
      'Province': item.province || 'N/A',
      'Date Scanned': formatDate(item.dateScanned),
      'Status': item.status,
      'Extent of Damage': item.damagePercentage,
      'Treatment': item.treatment,
      'Mobile Number': item.mobileNumber || 'N/A',
      'Latitude': item.latitude || 'N/A',
      'Longitude': item.longitude || 'N/A',
    }));
    
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportData);
    XLSX.utils.book_append_sheet(wb, ws, 'Cases');
    const fileName = `case_monitoring_data_${new Date().toISOString().split('T')[0]}.xlsx`;
    XLSX.writeFile(wb, fileName);
    setShowDownloadMenu(false);
    
    showToast(`Exported ${exportData.length} cases to Excel successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported case monitoring data to Excel',
        { 
          count: exportData.length, 
          filter: activeFilter,
          fileName,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  // Download summary CSV
  const downloadSummaryCSV = () => {
    let csvContent = 'Case Monitoring Summary Report\n';
    csvContent += `Generated: ${new Date().toLocaleString()}\n\n`;
    
    csvContent += 'Status Distribution\n';
    csvContent += 'Status,Count\n';
    filterOptions.forEach(status => {
      if (status !== 'All') {
        const count = caseData.filter(c => c.status.toLowerCase() === status.toLowerCase()).length;
        csvContent += `"${getStatusLabel(status)}",${count}\n`;
      }
    });
    
    csvContent += '\nSeverity Distribution\n';
    csvContent += 'Severity,Count\n';
    uniqueSeverity.forEach(severity => {
      const count = caseData.filter(c => c.severity.toLowerCase() === severity).length;
      csvContent += `"${severity.charAt(0).toUpperCase() + severity.slice(1)}",${count}\n`;
    });
    
    csvContent += '\nDisease Distribution\n';
    csvContent += 'Disease,Count\n';
    uniqueDiseases.forEach(disease => {
      const count = caseData.filter(c => c.diseaseName === disease).length;
      csvContent += `"${disease}",${count}\n`;
    });
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `case_monitoring_summary_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowDownloadMenu(false);
    
    showToast('Summary report exported successfully', 'success');
  };

  // Download as PDF
  const downloadPDF = () => {
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    let yOffset = 10;
    
    // Simple Header
    doc.setFontSize(20);
    doc.setTextColor(40, 40, 40);
    doc.setFont('helvetica', 'bold');
    doc.text('RiceCue - Case Monitoring Report', pageWidth / 2, yOffset + 5, { align: 'center' });
    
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
    doc.text(`Filter: ${activeFilter}`, 14, yOffset + 10);
    doc.text(`Total Records: ${sortedData.length}`, 14, yOffset + 15);
    
    // Prepare table data
    const tableData = sortedData.map(item => [
      formatFarmerName(item.farmerName),
      item.diseaseName,
      item.severity.charAt(0).toUpperCase() + item.severity.slice(1),
      item.barangay || 'N/A',
      formatDate(item.dateScanned),
      `${item.damagePercentage}%`,
      getStatusLabel(item.status)
    ]);
    
    // Add table
    autoTable(doc, {
      head: [['Farmer', 'Disease', 'Severity', 'Location', 'Date', 'Damage', 'Status']],
      body: tableData,
      startY: yOffset + 20,
      styles: {
        fontSize: 8,
        cellPadding: 2,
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
        0: { cellWidth: 30 }, // Farmer
        1: { cellWidth: 35 }, // Disease
        2: { cellWidth: 20 }, // Severity
        3: { cellWidth: 30 }, // Location
        4: { cellWidth: 22 }, // Date
        5: { cellWidth: 18 }, // Damage
        6: { cellWidth: 20 }, // Status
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
    const fileName = `Case_Monitoring_Report_${new Date().toISOString().split('T')[0]}.pdf`;
    doc.save(fileName);
    setShowDownloadMenu(false);
    
    showToast(`Exported ${sortedData.length} cases to PDF successfully`, 'success');
    
    if (currentUser?.uid || currentUser?.id) {
      logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        'Exported case monitoring data to PDF',
        { 
          count: sortedData.length, 
          filter: activeFilter,
          fileName,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 w-full">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <Eye className="w-5 h-5 sm:w-6 sm:h-6 text-white animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Case Monitoring</h1>
              <p className="text-sm sm:text-base text-gray-600">
                {geocodingProgress > 0 ? `Processing locations... ${geocodingProgress}%` : 'Loading cases...'}
              </p>
            </div>
          </div>
          <div className="space-y-2">
            <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
            {geocodingProgress > 0 && (
              <div className="w-full bg-gray-200 rounded-full h-2">
                <div 
                  className="bg-green-500 h-2 rounded-full transition-all duration-300 ease-out"
                  style={{ width: `${geocodingProgress}%` }}
                ></div>
              </div>
            )}
          </div>
        </div>
        
        {/* Show GIF while loading or geocoding */}
        {(geocodingProgress === 0 || (geocodingProgress > 0 && geocodingProgress < 100)) && (
          <div className="flex flex-col items-center justify-center min-h-[60vh]">
            <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-1 flex items-center justify-center">
              <img 
                src="/RiceCue_GIF.gif" 
                alt="RiceCue Loading" 
                className="w-32 h-32 object-contain rounded-xl"
              />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (error) {
    return (
      <div className="space-y-6 w-full">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center justify-center py-12">
            <div className="text-center bg-red-50 border border-red-200 rounded-lg p-8 max-w-md">
              <div className="text-red-600 text-4xl mb-4">⚠️</div>
              <h3 className="text-xl font-bold text-red-800 mb-2">Error Loading Cases</h3>
              <p className="text-red-600 mb-4">{error}</p>
              <button
                onClick={() => fetchCases()}
                className="bg-red-600 hover:bg-red-700 text-white px-6 py-2 rounded-lg font-medium transition-colors"
              >
                Retry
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

      <div className="space-y-6">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <Eye className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Case Monitoring</h1>
              <p className="text-sm sm:text-base text-gray-600">Monitor and track rice disease cases in real-time</p>
            </div>
          </div>
          <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
        </div>

        {/* Filters and Controls - All in One Row */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4">
          {/* Top Row: Tabs, Search, Refresh */}
          <div className="flex flex-col lg:flex-row flex-wrap items-stretch lg:items-center justify-between gap-3 mb-4">
            <div className="flex bg-gray-100 rounded-xl p-1.5 overflow-x-auto w-full lg:w-auto">
            {filterOptions.map((filter) => {
              let count = 0;
              const nonHealthyCases = caseData.filter(c => c.status.toLowerCase().trim() !== 'healthy');
              
              if (filter === 'All') {
                count = nonHealthyCases.length;  // Changed from caseData.length
              } else if (filter === 'archived') {
                count = nonHealthyCases.filter((c) => {
                  const status = c.status.toLowerCase().trim();
                  return status === 'archived' || status === 'archive';
                }).length;
              } else {
                count = nonHealthyCases.filter((c) => c.status.toLowerCase().trim() === filter.toLowerCase().trim()).length;
              }
                
                return (
                  <button
                    key={filter}
                    onClick={() => setActiveFilter(filter)}
                    className={`flex-1 lg:flex-none text-center px-2 sm:px-5 py-1.5 sm:py-2 rounded-lg font-medium text-xs sm:text-sm transition-all duration-200 whitespace-nowrap ${
                      activeFilter === filter
                        ? 'bg-white shadow text-green-600'
                        : 'text-gray-700 hover:text-green-700 hover:bg-white/70'
                    }`}
                  >
                    {getStatusLabel(filter)} ({count})
                  </button>
                );
              })}
            </div>

            <div className="flex flex-row flex-wrap items-stretch gap-3 w-full sm:w-auto">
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
                onClick={() => fetchCases(true)}
                disabled={refreshing}
                className="bg-blue-500 hover:bg-blue-600 disabled:bg-gray-400 disabled:cursor-not-allowed text-white px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200"
              >
                <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
                {refreshing ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>
          </div>

          {/* Bottom Row: Advanced Filters and Export */}
          <div className="flex flex-row flex-wrap items-center justify-between gap-3 pt-3 border-t border-gray-200">
            {/* Advanced Filter Button */}
            <button
              onClick={() => setShowFilterPanel(!showFilterPanel)}
              className={`flex items-center justify-center gap-2 px-4 sm:px-5 py-2 rounded-xl font-medium text-xs sm:text-sm transition-all ${
                hasActiveFilters()
                  ? 'bg-gradient-to-r from-green-500 to-green-600 text-white hover:from-green-600 hover:to-green-700'
                  : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
              }`}
            >
              <Filter className="w-4 h-4" />
              <span>Advanced Filters</span>
              {showFilterPanel ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {hasActiveFilters() && (
                <span className="bg-white text-green-600 rounded-full px-2 py-0.5 text-xs font-bold ml-1">
                  Active
                </span>
              )}
            </button>

            {/* Export Download Button */}
            <div className="relative">
              <button
                onClick={() => setShowDownloadMenu(!showDownloadMenu)}
                className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white px-4 sm:px-5 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center gap-2 shadow-md transition-all duration-200"
              >
                <Download className="w-4 h-4" />
                <span>Export</span>
              </button>

              {/* Download Menu Dropdown */}
              {showDownloadMenu && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-lg shadow-xl border border-gray-200 z-50">
                  <div className="py-2">
                    <button
                      onClick={downloadCSV}
                      className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                    >
                      <FileDown className="w-4 h-4 text-green-600" />
                      <div>
                        <div className="font-medium">Export Disease Cases (CSV)</div>
                        <div className="text-xs text-gray-500">All disease records with details</div>
                      </div>
                    </button>

                    <button
                      onClick={downloadExcel}
                      className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                    >
                      <FileDown className="w-4 h-4 text-green-600" />
                      <div>
                        <div className="font-medium">Export Disease Cases (Excel)</div>
                        <div className="text-xs text-gray-500">All disease records formatted</div>
                      </div>
                    </button>

                    <button
                      onClick={downloadPDF}
                      className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                    >
                      <FileDown className="w-4 h-4 text-red-600" />
                      <div>
                        <div className="font-medium">Export Report (PDF)</div>
                        <div className="text-xs text-gray-500">Formatted disease report</div>
                      </div>
                    </button>

                    <button
                      onClick={downloadSummaryCSV}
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

        {/* Collapsible Advanced Filter Panel */}
        {showFilterPanel && (
          <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-4 sm:p-6 animate-in slide-in-from-top duration-300">
            {/* Header */}
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base sm:text-lg font-semibold text-gray-800 flex items-center gap-2">
                <Filter className="w-5 h-5 text-green-600" />
                Advanced Filters
              </h3>
              <div className="flex items-center gap-2">
                {hasActiveFilters() && (
                  <button
                    onClick={clearAllFilters}
                    className="text-xs sm:text-sm text-red-600 hover:text-red-700 underline"
                  >
                    Clear All
                  </button>
                )}
                <button
                  onClick={() => setShowFilterPanel(false)}
                  className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Filters Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
              {/* Date Range Filter */}
              <div className="space-y-3">
                <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                  <Calendar className="w-4 h-4 text-green-600" />
                  Date Range
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs text-gray-600 mb-1 block">Start Date</label>
                    <input
                      type="date"
                      value={filters.startDate}
                      max={new Date().toISOString().split('T')[0]}
                      onChange={(e) => setFilters((prev) => ({ ...prev, startDate: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 text-xs sm:text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-gray-600 mb-1 block">End Date</label>
                    <input
                      type="date"
                      value={filters.endDate}
                      max={new Date().toISOString().split('T')[0]}
                      onChange={(e) => setFilters((prev) => ({ ...prev, endDate: e.target.value }))}
                      className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 text-xs sm:text-sm"
                    />
                  </div>
                </div>
              </div>

              {/* Disease Filter */}
              <div className="space-y-3">
                <label className="text-sm font-semibold text-gray-700">Disease Type</label>
                <div className="flex flex-wrap gap-2">
                  {uniqueDiseases.map((disease) => (
                    <button
                      key={disease}
                      onClick={() => toggleFilter('selectedDiseases', disease)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        filters.selectedDiseases.includes(disease)
                          ? 'bg-green-600 text-white shadow-md'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {disease}
                    </button>
                  ))}
                </div>
              </div>

              {/* Severity Filter */}
              <div className="space-y-3">
                <label className="text-sm font-semibold text-gray-700">Severity Level</label>
                <div className="flex flex-wrap gap-2">
                  {uniqueSeverity.map((severity) => (
                    <button
                      key={severity}
                      onClick={() => toggleFilter('selectedSeverity', severity)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-all ${
                        filters.selectedSeverity.includes(severity)
                          ? 'bg-orange-600 text-white shadow-md'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {severity}
                    </button>
                  ))}
                </div>
              </div>

              {/* Barangay Filter */}
              <div className="space-y-3">
                <label className="text-sm font-semibold text-gray-700">Barangay Location</label>
                <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto pr-1">
                  {uniqueBarangays.slice(0, 20).map((barangay) => (
                    <button
                      key={barangay}
                      onClick={() => toggleFilter('selectedBarangays', barangay)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                        filters.selectedBarangays.includes(barangay)
                          ? 'bg-blue-600 text-white shadow-md'
                          : 'bg-gray-100 text-gray-700 hover:bg-gray-200'
                      }`}
                    >
                      {barangay}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}


        {/* Active Filters Summary */}
        {hasActiveFilters() && (
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 sm:p-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium text-blue-800">Active Filters:</span>
              {filters.startDate && (
                <span className="px-2 py-1 bg-blue-100 text-blue-800 rounded text-xs">
                  From: {filters.startDate}
                </span>
              )}
              {filters.endDate && (
                <span className="px-2 py-1 bg-blue-100 text-blue-800 rounded text-xs">
                  To: {filters.endDate}
                </span>
              )}
              {filters.selectedDiseases.map(d => (
                <span key={d} className="px-2 py-1 bg-green-100 text-green-800 rounded text-xs">
                  {d}
                </span>
              ))}
              {filters.selectedSeverity.map(s => (
                <span key={s} className="px-2 py-1 bg-orange-100 text-orange-800 rounded text-xs capitalize">
                  {s}
                </span>
              ))}
              {filters.selectedBarangays.map(b => (
                <span key={b} className="px-2 py-1 bg-blue-100 text-blue-800 rounded text-xs">
                  {b}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Bulk Actions Bar */}
        {selectedCases.length > 0 && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <span className="text-sm font-medium text-blue-800">
                {selectedCases.length} case(s) selected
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
                  <div className="flex items-center justify-center">
                    <input
                      type="checkbox"
                      checked={sortedData.length > 0 && selectedCases.length === sortedData.length}
                      onChange={toggleSelectAll}
                      className="w-4 h-4 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500 focus:ring-2"
                    />
                  </div>
                </th>
                <th
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('disease')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Disease {getSortIcon('disease')}
                  </span>
                </th>
                <th
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('severity')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Severity {getSortIcon('severity')}
                  </span>
                </th>
                <th
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('location')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Location {getSortIcon('location')}
                  </span>
                </th>
                <th
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('date')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Date Scanned {getSortIcon('date')}
                  </span>
                </th>
                <th
                  className="px-4 sm:px-6 py-3 sm:py-4 cursor-pointer hover:bg-gray-100 transition-colors select-none"
                  onClick={() => handleSort('farmer')}
                >
                  <span className="inline-flex items-center justify-center gap-1">
                    Farmer {getSortIcon('farmer')}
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
              {sortedData.map((item) => (
                <tr key={`${item.parentDocId}_${item.id}`} className="hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3 sm:py-4">
                    <div className="flex items-center justify-center">
                      <input
                        type="checkbox"
                        checked={selectedCases.includes(item.id)}
                        onChange={() => toggleCaseSelection(item.id)}
                        className="w-4 h-4 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500 focus:ring-2"
                      />
                    </div>
                  </td>

                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-left">
                    <div className="flex items-center gap-3">
                      {item.firebaseImageUrl ? (
                        <img
                          src={item.firebaseImageUrl}
                          alt={item.diseaseName}
                          referrerPolicy="no-referrer"
                          className="w-10 h-10 sm:w-12 sm:h-12 object-cover rounded-md border border-gray-300 flex-shrink-0"
                          onError={(e) => {
                            (e.target as HTMLImageElement).style.display = 'none';
                            const parent = (e.target as HTMLImageElement).parentElement;
                            if (parent) {
                              const placeholder = document.createElement('div');
                              placeholder.className = 'w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center bg-gray-200 rounded-md border border-gray-300 flex-shrink-0';
                              placeholder.innerHTML = '<svg class="w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"></path></svg>';
                              parent.insertBefore(placeholder, e.target as Node);
                            }
                          }}
                        />
                      ) : (
                        <div className="w-10 h-10 sm:w-12 sm:h-12 flex items-center justify-center bg-gray-200 rounded-md border border-gray-300 flex-shrink-0">
                          <ImageIcon className="w-5 h-5 text-gray-400" />
                        </div>
                      )}
                      <span className="font-semibold text-gray-900">{item.diseaseName}</span>
                    </div>
                  </td>

                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span className={`inline-flex px-3 py-1 rounded-full text-xs font-semibold ${getSeverityColor(item.severity)}`}>
                      {item.severity.charAt(0).toUpperCase() + item.severity.slice(1)}
                    </span>
                  </td>

                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-gray-700">{item.barangay || 'Unknown'}</td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-gray-700">{formatDate(item.dateScanned)}</td>
                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-gray-700">{formatFarmerName(item.farmerName)}</td>

                  <td className="px-4 sm:px-6 py-3 sm:py-4">
                    <span
                      className={`inline-flex px-3 py-1 rounded-full text-xs font-semibold ${getStatusColor(item.status)}`}
                    >
                      {getStatusLabel(item.status)}
                    </span>
                  </td>

                  <td className="px-4 sm:px-6 py-3 sm:py-4 text-center flex justify-center gap-2">
                    <button
                      onClick={() => handleView(item)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-blue-300 rounded-md text-[10px] sm:text-xs text-blue-600 hover:bg-blue-50 transition-colors"
                    >
                      <Eye className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>View</span>
                    </button>

                    <button
                      onClick={() => handleDeleteCase(item)}
                      className="flex flex-col items-center px-1.5 sm:px-2 py-0.5 sm:py-1 border border-red-300 rounded-md text-[10px] sm:text-xs text-red-600 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5 sm:w-4 sm:h-4 mb-0.5" />
                      <span>Delete</span>
                    </button>
                  </td>
                </tr>
              ))}
              {sortedData.length === 0 && (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-gray-400">
                    <div className="flex flex-col items-center">
                      <Eye className="w-12 h-12 text-gray-300 mb-2" />
                      <p className="text-lg">No cases found</p>
                      <p className="text-sm">
                        {caseData.length === 0
                          ? 'No scan records in the database'
                          : 'Try adjusting your search or filter criteria'}
                      </p>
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
            <div className="text-xl font-bold text-blue-600">
              {caseData.filter(c => c.status.toLowerCase().trim() !== 'healthy').length}
            </div>
            <div className="text-xs text-gray-600">Total Cases</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-orange-600">
              {caseData.filter(c => c.status.toLowerCase().trim() === 'pending').length}
            </div>
            <div className="text-xs text-gray-600">Pending</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-green-600">
              {caseData.filter(c => c.status.toLowerCase().trim() === 'treated').length}
            </div>
            <div className="text-xs text-gray-600">Treated</div>
          </div>
          <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100">
            <div className="text-xl font-bold text-gray-700">
              {caseData.filter(c => {
                const status = c.status.toLowerCase().trim();
                return status === 'archived' || status === 'archive';
              }).length}
            </div>
            <div className="text-xs text-gray-600">Archived</div>
          </div>
        </div>

        {/* Bulk Delete Confirmation Modal */}
        {showBulkDeleteModal && selectedCases.length > 0 && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Multiple Cases</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete{' '}
                  <strong className="text-red-600">{selectedCases.length}</strong>{' '}
                  selected case(s)? This action cannot be undone.
                </p>
                {selectedCases.length <= 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="font-medium text-gray-700 mb-2">Cases to be deleted:</p>
                    <ul className="space-y-1 text-left">
                      {selectedCases.map(caseId => {
                        const caseItem = caseData.find(c => c.id === caseId);
                        return caseItem ? (
                          <li key={caseId} className="text-gray-600">
                            • {caseItem.diseaseName} - {formatFarmerName(caseItem.farmerName)}
                          </li>
                        ) : null;
                      })}
                    </ul>
                  </div>
                )}
                {selectedCases.length > 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="text-gray-600">
                      {selectedCases.length} cases from {new Set(selectedCases.map(id => {
                        const item = caseData.find(c => c.id === id);
                        return item?.farmerName || 'Unknown';
                      })).size} farmer(s) will be deleted.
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

        {/* Delete Confirmation Modal */}
        {showDeleteModal && caseToDelete && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Case</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete the <strong>{caseToDelete.diseaseName}</strong> case 
                  for <strong>{formatFarmerName(caseToDelete.farmerName)}</strong>? 
                  This action cannot be undone.
                </p>
                
                <div className="flex gap-3">
                  <button
                    onClick={() => {
                      setShowDeleteModal(false);
                      setCaseToDelete(null);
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

        {/* Full Size Image Modal */}
        {showImageModal && selectedCase && selectedCase.firebaseImageUrl && (
          <div className="fixed inset-0 bg-black bg-opacity-75 flex items-center justify-center z-[60]">
            <div className="relative max-w-4xl max-h-[90vh] mx-4">
              <button 
                onClick={() => setShowImageModal(false)}
                className="absolute -top-10 right-0 text-white hover:text-gray-300 text-2xl z-10"
              >
                ✕
              </button>
              <img
                src={selectedCase.firebaseImageUrl}
                alt="Disease Scan - Full View"
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[90vh] object-contain rounded-lg shadow-2xl"
              />
              <div className="absolute bottom-0 left-0 right-0 bg-black bg-opacity-50 text-white p-3 rounded-b-lg">
                <p className="text-sm">{selectedCase.diseaseName} - {formatFarmerName(selectedCase.farmerName)}</p>
                <p className="text-xs text-gray-300">Scanned on {formatDate(selectedCase.dateScanned)}</p>
              </div>
            </div>
          </div>
        )}

        {/* View Modal */}
        {showViewModal && selectedCase && (
          <div 
            className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50"
            onClick={() => setShowViewModal(false)}
          >
            <div 
              className="bg-white rounded-2xl shadow-xl p-6 max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto relative"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Close Button */}
              <button 
                onClick={() => setShowViewModal(false)}
                className="absolute top-3 right-3 text-gray-400 hover:text-gray-600 text-lg z-10"
              >
                ✕
              </button>

              {/* Top Section with Image & Basic Info */}
              <div className="flex flex-col sm:flex-row items-start gap-4 border-b pb-4 mb-4">
                {selectedCase.firebaseImageUrl ? (
                  <div 
                    className="w-full sm:w-48 h-40 flex-shrink-0 cursor-pointer" 
                    onClick={() => !imageError && !imageLoading && setShowImageModal(true)}
                    title="Click to view full image"
                  >
                    {imageLoading && !imageError && (
                      <div className="w-full h-full flex items-center justify-center bg-gray-300 rounded-md animate-pulse">
                        <ImageIcon className="w-12 h-12 text-gray-400" />
                        <span className="text-xs text-gray-600 ml-2">Loading...</span>
                      </div>
                    )}
                    
                    {imageError && (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-yellow-50 rounded-md border border-yellow-200 p-2">
                        <ImageIcon className="w-12 h-12 text-yellow-500 mb-2" />
                        <p className="text-xs text-yellow-800 text-center mb-2">Image unavailable</p>
                        <a 
                          href={selectedCase.firebaseImageUrl} 
                          target="_blank" 
                          rel="noopener noreferrer"
                          className="text-xs text-blue-600 hover:underline"
                          onClick={(e) => e.stopPropagation()}
                        >
                          Open in new tab
                        </a>
                      </div>
                    )}
                    
                    {!imageError && (
                      <img 
                        src={selectedCase.firebaseImageUrl} 
                        alt="Disease scan"
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover rounded-md border border-gray-300 shadow-sm hover:shadow-md transition-all ${
                          imageLoading ? 'opacity-0 absolute' : 'opacity-100'
                        }`}
                        onLoad={() => {
                          console.log('✅ Image loaded successfully');
                          setImageLoading(false);
                          setImageError(false);
                        }}
                        onError={(e) => {
                          console.error('❌ Image failed to load:', selectedCase.firebaseImageUrl);
                          console.error('Error details:', e);
                          setImageLoading(false);
                          setImageError(true);
                        }}
                      />
                    )}
                  </div>
                ) : (
                  <div className="w-full sm:w-48 h-40 flex items-center justify-center bg-gray-200 rounded-md border border-gray-300 text-gray-500 text-sm font-medium flex-shrink-0">
                    <div className="text-center">
                      <ImageIcon className="w-12 h-12 text-gray-400 mx-auto mb-1" />
                      <span className="text-xs">No Image</span>
                    </div>
                  </div>
                )}

                <div className="flex-1">
                  <h2 className="text-xl font-bold text-gray-800 mb-3">{selectedCase.diseaseName}</h2>
                  <p className="text-gray-600 text-sm mb-3">
                    Farmer: <span className="font-semibold text-gray-800">{formatFarmerName(selectedCase.farmerName)}</span>
                  </p>
                  
                  <div className="space-y-2 text-sm">
                    <div className="flex items-center gap-2">
                      <span className="text-gray-500">Severity:</span>
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getSeverityColor(selectedCase.severity)}`}>
                        {selectedCase.severity.charAt(0).toUpperCase() + selectedCase.severity.slice(1)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-gray-500">Status:</span>
                      <span className={`px-3 py-1 rounded-full text-xs font-semibold ${getStatusColor(selectedCase.status)}`}>
                        {getStatusLabel(selectedCase.status)}
                      </span>
                    </div>

                    <div>
                      <span className="text-gray-500">Date Scanned:</span>
                      <span className="text-gray-800 font-medium ml-2">{formatDate(selectedCase.dateScanned)}</span>
                    </div>

                    {selectedCase.mobileNumber && (
                      <div>
                        <span className="text-gray-500">Contact Number:</span>
                        <span className="text-gray-800 font-medium font-mono ml-2">{selectedCase.mobileNumber}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Affected Trees and Location - Side by Side Below */}
              <div className="grid grid-cols-2 gap-4 text-sm mb-4 pb-4 border-b">
                <div>
                  <span className="text-gray-500">Extent of Damage:</span>
                  <span className="text-gray-800 font-medium ml-2">{`${selectedCase.damagePercentage}%`}</span>
                </div>

                {selectedCase.barangay && (
                  <div>
                    <span className="text-gray-500">Location:</span>
                    <span className="text-green-700 font-semibold ml-2">{selectedCase.barangay}</span>
                  </div>
                )}
              </div>

              {/* Treatment Recommendation */}
              <div className="text-sm">
                <label className="text-gray-500 text-xs font-semibold">Treatment Recommendation</label>
                <div className="mt-2 p-3 bg-gray-50 rounded-lg border border-gray-200">
                  <p className="text-gray-700 whitespace-pre-line leading-relaxed">{selectedCase.treatment}</p>
                </div>
              </div>

              {/* Footer Actions */}
              <div className="flex gap-3 mt-6">
                <button
                  onClick={() => setShowViewModal(false)}
                  className="flex-1 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 text-sm font-medium transition-colors"
                >
                  Close
                </button>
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

export default CaseMonitoring;