import React, { useEffect, useRef, useState } from 'react';
import { TrendingUp, Download, Filter, X, Calendar, FileDown, ChevronDown, ChevronUp } from 'lucide-react';
import * as Chart from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { Firestore, collectionGroup, getDocs, query, doc, getDoc } from 'firebase/firestore';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// Register Chart.js components
const { Chart: ChartJS, registerables } = Chart;
ChartJS.register(...registerables, ChartDataLabels);

interface ReportsProps {
  db: Firestore;
}

interface ScanData {
  diseaseName: string;
  severity: string;
  status: string;
  barangay: string | null;
  dateScanned: number;
  latitude: number | null;
  longitude: number | null;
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
const reverseGeocode = async (lat: number, lng: number, fallbackBarangay?: string): Promise<string> => {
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
      const barangay = feature.text || feature.place_name || fallbackBarangay || '';
      return barangay;
    }
    
    return fallbackBarangay || '';
  } catch (error) {
    console.error('Reverse geocoding error:', error);
    return fallbackBarangay || '';
  }
};

const Reports: React.FC<ReportsProps> = ({ db }) => {
  const [showAllDiseases, setShowAllDiseases] = useState(false);
  const [showAllBarangays, setShowAllBarangays] = useState(false);
  const [loading, setLoading] = useState(true);
  const [geocodingProgress, setGeocodingProgress] = useState(0);
  const [scansData, setScansData] = useState<ScanData[]>([]);
  const [showFilterPanel, setShowFilterPanel] = useState(false);
  const [showDownloadMenu, setShowDownloadMenu] = useState(false);
  const [timePeriod, setTimePeriod] = useState<'day' | 'week' | 'month' | 'year'>('month');
  const [diseaseDistTimePeriod, setDiseaseDistTimePeriod] = useState<'day' | 'week' | 'month' | 'year'>('month');
  const [diseaseTrendsTimePeriod, setDiseaseTrendsTimePeriod] = useState<'day' | 'week' | 'month' | 'year'>('day');
  const [totalScannedTimePeriod, setTotalScannedTimePeriod] = useState<'day' | 'week' | 'month' | 'year'>('week');
  
  // Filter state
  const [filters, setFilters] = useState<FilterState>({
    startDate: '',
    endDate: '',
    selectedDiseases: [],
    selectedBarangays: [],
    selectedSeverity: []
  });
  
  const barChartRef = useRef<HTMLCanvasElement>(null);
  const pieChartRef = useRef<HTMLCanvasElement>(null);
  const radarChartRef = useRef<HTMLCanvasElement>(null);
  const lineChartRef = useRef<HTMLCanvasElement>(null);
  const areaChartRef = useRef<HTMLCanvasElement>(null);
  const barChartInstance = useRef<Chart.Chart | null>(null);
  const pieChartInstance = useRef<Chart.Chart | null>(null);
  const radarChartInstance = useRef<Chart.Chart | null>(null);
  const lineChartInstance = useRef<Chart.Chart | null>(null);
  const areaChartInstance = useRef<Chart.Chart | null>(null);

  // Disease color mapping
  const diseaseColors: { [key: string]: string } = {
    'Brown Spot': '#3CB794',
    'Bacterial Leaf Blight': '#2A6F7F',
    'Sheath Blight': '#F7A36B',
    'Tungro': '#F4D35E',
    'Rice Blast': '#F2765D',
  };

  useEffect(() => {
    fetchScans();
  }, [db]);

  // Cache for reverse geocoding to avoid duplicate API calls
  const geocodingCache = useRef<Map<string, string>>(new Map());

  const fetchScans = async () => {
    try {
      setLoading(true);
      console.log('Fetching scans from Firestore...');
      
      const scansQuery = query(collectionGroup(db, 'scans'));
      const snapshot = await getDocs(scansQuery);
      
      console.log('Total documents found:', snapshot.size);
      
      if (snapshot.empty) {
        console.warn('No scan documents found');
        setLoading(false);
        return;
      }

      // Cache for user barangays
      const userBarangayCache: { [userId: string]: string } = {};

      // First pass: process basic data and fetch user barangays if needed
      const basicScans: ScanData[] = [];
      
      for (const docSnapshot of snapshot.docs) {
        const data = docSnapshot.data();
        const docPath = docSnapshot.ref.path;
        const userId = docPath.split('/')[1];
        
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

        // Fetch user barangay if scan doesn't have one
        if (userId && !data.barangay && !userBarangayCache[userId]) {
          try {
            const userDocRef = doc(db, 'users', userId);
            const userDoc = await getDoc(userDocRef);
            if (userDoc.exists()) {
              const userData = userDoc.data();
              userBarangayCache[userId] = userData.barangay || '';
            }
          } catch (error) {
            console.error(`Error fetching user data for ${userId}:`, error);
          }
        }

        const diseaseName = data.diseaseName || 'Unknown';
        const locationName = data.barangay || (userId ? userBarangayCache[userId] : null) || null;
        
        // Only include scans that have a barangay
        if (locationName) {
          basicScans.push({
            diseaseName: diseaseName,
            severity: (data.severity || 'unknown').toLowerCase(),
            status: (data.status || 'pending').toLowerCase(),
            barangay: locationName,
            dateScanned: dateScannedValue,
            latitude: data.latitude || null,
            longitude: data.longitude || null,
          });
        }
      }

      // Set basic data immediately for faster initial render
      setScansData(basicScans);
      console.log('Processed basic scans:', basicScans.length);

      // Second pass: geocode only unique coordinates in batches
      const uniqueCoordinates = new Map<string, { lat: number; lng: number; scans: ScanData[] }>();
      
      basicScans.forEach(scan => {
        if (scan.latitude && scan.longitude) {
          const key = `${scan.latitude.toFixed(4)},${scan.longitude.toFixed(4)}`;
          if (!uniqueCoordinates.has(key)) {
            uniqueCoordinates.set(key, {
              lat: scan.latitude,
              lng: scan.longitude,
              scans: []
            });
          }
          uniqueCoordinates.get(key)!.scans.push(scan);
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
        const updatedScans = basicScans.map(scan => {
          if (scan.latitude && scan.longitude) {
            const key = `${scan.latitude.toFixed(4)},${scan.longitude.toFixed(4)}`;
            const geocodedName = geocodingResults.get(key);
            if (geocodedName) {
              return { ...scan, barangay: geocodedName };
            }
          }
          return scan;
        });
        
        setScansData(updatedScans);
      }

    } catch (error) {
      console.error('Error fetching scans:', error);
    } finally {
      setLoading(false);
    }
  };

  // Filter scans based on current filters
  const getFilteredScans = (): ScanData[] => {
    return scansData.filter(scan => {
      // Date filter
      if (filters.startDate) {
        const startDate = new Date(filters.startDate).getTime();
        if (scan.dateScanned < startDate) return false;
      }
      
      if (filters.endDate) {
        const endDate = new Date(filters.endDate).setHours(23, 59, 59, 999);
        if (scan.dateScanned > endDate) return false;
      }
      
      // Disease filter
      if (filters.selectedDiseases.length > 0 && !filters.selectedDiseases.includes(scan.diseaseName)) {
        return false;
      }
      
      // Barangay filter
      if (filters.selectedBarangays.length > 0 && !filters.selectedBarangays.includes(scan.barangay || '')) {
        return false;
      }
      
      // Severity filter
      if (filters.selectedSeverity.length > 0 && !filters.selectedSeverity.includes(scan.severity)) {
        return false;
      }
      
      return true;
    });
  };

  const filteredScans = getFilteredScans();

  // Get unique values for filter options
  const getUniqueValues = (key: keyof ScanData): string[] => {
    const values = scansData.map(scan => scan[key] as string).filter(Boolean);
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

  // Download as CSV
  const downloadCSV = () => {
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
    
    // Filter out Healthy scans - only export disease cases
    const diseaseScans = filteredScans.filter(scan => scan.diseaseName !== 'Healthy');
    
    // Professional CSV with metadata header
    let csvContent = '"RiceCue - FITS Tayabas City"\n';
    csvContent += '"Rice Leaf Disease Monitoring Report"\n';
    csvContent += `"Generated:","${formattedDate} at ${formattedTime}"\n`;
    csvContent += `"Report Period:","Multiple time ranges"\n`;
    csvContent += `"Total Disease Records:","${diseaseScans.length}"\n`;
    
    if (filters.startDate || filters.endDate) {
      csvContent += `"Date Filter:","${filters.startDate || 'Start'} to ${filters.endDate || 'End'}"\n`;
    }
    
    csvContent += '\n';
    
    // Data section with proper headers
    const headers = [
      'Date Scanned',
      'Disease Name',
      'Severity Level',
      'Case Status',
      'Barangay/Location',
      'Municipality',
      'Province',
      'Latitude',
      'Longitude'
    ];
    
    csvContent += headers.map(h => `"${h}"`).join(',') + '\n';
    
    // Format data rows with proper escaping and alignment (only disease cases)
    const csvData = diseaseScans.map(scan => {
      const dateFormatted = new Date(scan.dateScanned).toLocaleDateString('en-US', { 
        year: 'numeric', 
        month: 'short', 
        day: '2-digit' 
      });
      const timeFormatted = new Date(scan.dateScanned).toLocaleTimeString('en-US', { 
        hour: '2-digit', 
        minute: '2-digit',
        hour12: true 
      });
      
      return [
        `${dateFormatted} ${timeFormatted}`,
        scan.diseaseName || 'Unknown',
        scan.severity.charAt(0).toUpperCase() + scan.severity.slice(1),
        scan.status.charAt(0).toUpperCase() + scan.status.slice(1),
        scan.barangay || 'N/A',
        'Tayabas City',
        'Quezon',
        scan.latitude?.toFixed(6) || 'N/A',
        scan.longitude?.toFixed(6) || 'N/A'
      ];
    });
    
    csvContent += csvData.map(row => row.map(cell => `"${cell}"`).join(',')).join('\n');
    
    // Add footer
    csvContent += '\n';
    csvContent += '"---"\n';
    csvContent += `"Report generated by RiceCue System on ${formattedDate}"\n`;
    csvContent += '"For official use only - Rice Disease Monitoring System"\n';
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `RiceCue_Disease_Report_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowDownloadMenu(false);
  };

  // Download charts as PDF with proper rendering
  const downloadPDF = async () => {
    try {
      // Wait a bit to ensure all charts are fully rendered
      await new Promise(resolve => setTimeout(resolve, 500));
      
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      let yOffset = 10;

      // Simple Header
      pdf.setFontSize(20);
      pdf.setTextColor(40, 40, 40);
      pdf.setFont('helvetica', 'bold');
      pdf.text('RiceCue - Disease Visualization Report', pageWidth / 2, yOffset + 5, { align: 'center' });
      
      pdf.setFontSize(10);
      pdf.setFont('helvetica', 'normal');
      pdf.setTextColor(100, 100, 100);
      pdf.text('Rice Leaf Disease Detection & Monitoring System', pageWidth / 2, yOffset + 12, { align: 'center' });
      
      yOffset += 20;

      // Report metadata box (more compact)
      pdf.setFillColor(248, 250, 252);
      pdf.rect(15, yOffset, pageWidth - 30, 18, 'F');
      pdf.setDrawColor(220, 220, 220);
      pdf.setLineWidth(0.5);
      pdf.rect(15, yOffset, pageWidth - 30, 18);
      
      pdf.setFontSize(8);
      pdf.setTextColor(60, 60, 60);
      pdf.setFont('helvetica', 'normal');
      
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
      
      pdf.text(`Report Generated: ${formattedDate} at ${formattedTime}`, 20, yOffset + 5);
      pdf.text(`Analysis Period: Multiple time ranges`, 20, yOffset + 10);
      yOffset += 5;
      
      if (filters.startDate || filters.endDate) {
        pdf.text(`Custom Date Filter: ${filters.startDate || 'Start'} to ${filters.endDate || 'End'}`, 20, yOffset + 11);
        yOffset += 6;
      }
      
      yOffset += 20;

      // Executive Summary Section (more compact)
      pdf.setFillColor(34, 197, 94);
      pdf.rect(15, yOffset, 3, 6, 'F');
      pdf.setFontSize(12);
      pdf.setTextColor(40, 40, 40);
      pdf.setFont('helvetica', 'bold');
      pdf.text('EXECUTIVE SUMMARY', 20, yOffset + 4);
      yOffset += 10;
      
      // Summary stats in a professional grid
      const totalDiseasedScans = filteredScans.filter(s => s.diseaseName !== 'Healthy').length;
      const caseStatusData = getCaseStatusData();
      
      const summaryData = [
        ['Total Disease Cases', totalDiseasedScans.toString()],
        ['Pending Cases', (caseStatusData.find(d => d.label === 'Pending')?.value || 0).toString()],
        ['Treated Cases', (caseStatusData.find(d => d.label === 'Treated')?.value || 0).toString()],
        ['Archived Cases', (caseStatusData.find(d => d.label === 'Archived')?.value || 0).toString()]
      ];
      
      autoTable(pdf, {
        body: summaryData,
        startY: yOffset,
        theme: 'plain',
        styles: {
          fontSize: 9,
          cellPadding: 2.5,
        },
        columnStyles: {
          0: { fontStyle: 'bold', textColor: [60, 60, 60], cellWidth: 55 },
          1: { textColor: [34, 197, 94], fontStyle: 'bold', halign: 'right', cellWidth: 25 }
        },
        margin: { left: 20, right: 20 },
      });
      
      yOffset = (pdf as any).lastAutoTable.finalY + 15;

      // Function to add chart to PDF with professional styling (smaller size)
      const addChartToPDF = (canvas: HTMLCanvasElement | null, title: string, sectionNumber?: number, description?: string) => {
        if (!canvas) {
          console.warn(`Canvas for ${title} not found`);
          return;
        }
        
        try {
          const imgData = canvas.toDataURL('image/png', 1.0);
          // Reduced chart size for better fit
          const imgWidth = pageWidth - 40;
          const maxHeight = 85; // Maximum height for charts
          let imgHeight = (canvas.height * imgWidth) / canvas.width;
          
          // Scale down if too tall
          if (imgHeight > maxHeight) {
            const scale = maxHeight / imgHeight;
            imgHeight = maxHeight;
            const newWidth = imgWidth * scale;
            const xOffset = 15 + (imgWidth - newWidth) / 2;
            
            // Check if we need a new page
            if (yOffset + imgHeight + 30 > pageHeight - 25) {
              pdf.addPage();
              yOffset = 20;
            }
            
            // Section header with accent bar
            pdf.setFillColor(34, 197, 94);
            pdf.rect(15, yOffset, 3, 6, 'F');
            pdf.setFontSize(11);
            pdf.setTextColor(40, 40, 40);
            pdf.setFont('helvetica', 'bold');
            const displayTitle = sectionNumber ? `${sectionNumber}. ${title}` : title;
            pdf.text(displayTitle, 20, yOffset + 4);
            yOffset += 10;
            
            // Add description if provided
            if (description) {
              pdf.setFontSize(8);
              pdf.setFont('helvetica', 'normal');
              pdf.setTextColor(80, 80, 80);
              const descLines = pdf.splitTextToSize(description, pageWidth - 50);
              pdf.text(descLines, 20, yOffset);
              yOffset += (descLines.length * 3.5) + 5;
            }
            
            // Add chart with subtle border
            pdf.setDrawColor(230, 230, 230);
            pdf.setLineWidth(0.5);
            pdf.rect(xOffset, yOffset, newWidth, imgHeight);
            pdf.addImage(imgData, 'PNG', xOffset, yOffset, newWidth, imgHeight);
            yOffset += imgHeight + 12;
          } else {
            // Check if we need a new page
            if (yOffset + imgHeight + 30 > pageHeight - 25) {
              pdf.addPage();
              yOffset = 20;
            }
            
            // Section header with accent bar
            pdf.setFillColor(34, 197, 94);
            pdf.rect(15, yOffset, 3, 6, 'F');
            pdf.setFontSize(11);
            pdf.setTextColor(40, 40, 40);
            pdf.setFont('helvetica', 'bold');
            const displayTitle = sectionNumber ? `${sectionNumber}. ${title}` : title;
            pdf.text(displayTitle, 20, yOffset + 4);
            yOffset += 10;
            
            // Add description if provided
            if (description) {
              pdf.setFontSize(8);
              pdf.setFont('helvetica', 'normal');
              pdf.setTextColor(80, 80, 80);
              const descLines = pdf.splitTextToSize(description, pageWidth - 50);
              pdf.text(descLines, 20, yOffset);
              yOffset += (descLines.length * 3.5) + 5;
            }
            
            // Add chart with subtle border
            pdf.setDrawColor(230, 230, 230);
            pdf.setLineWidth(0.5);
            pdf.rect(20, yOffset, imgWidth, imgHeight);
            pdf.addImage(imgData, 'PNG', 20, yOffset, imgWidth, imgHeight);
            yOffset += imgHeight + 12;
          }
        } catch (error) {
          console.error(`Error adding chart ${title}:`, error);
        }
      };

      // Add all charts with section numbers
      console.log('Adding charts to PDF...');
      
      // Get data for insights
      const currentDiseaseData = getDiseaseData();
      const currentRadarData = getRadarData();
      
      // Calculate key insights for Disease Distribution
      const topDisease = currentDiseaseData.length > 0 ? currentDiseaseData[0] : null;
      const totalDiseaseCount = filteredScans.filter(s => s.diseaseName !== 'Healthy').length;
      const diseaseDistDesc = `This chart shows the distribution of different rice leaf diseases detected over the selected time period. Each disease is represented by a different colored bar, allowing for easy comparison of disease prevalence across different time intervals.\n\nKey Insights: ${totalDiseaseCount} total disease cases detected. ${topDisease ? `${topDisease.name} is the most prevalent disease, accounting for ${topDisease.percentage}% of all cases.` : 'No disease data available.'}`;
      
      addChartToPDF(
        barChartRef.current, 
        `Disease Distribution (${diseaseDistTimePeriod === 'day' ? 'Daily' : diseaseDistTimePeriod === 'week' ? 'Weekly' : diseaseDistTimePeriod === 'year' ? 'Yearly' : 'Monthly'})`, 
        1,
        diseaseDistDesc
      );
      
      // Add pie chart with colored legend
      if (pieChartRef.current) {
        try {
          const imgData = pieChartRef.current.toDataURL('image/png', 1.0);
          const imgWidth = 70; // Compact size for pie chart
          const imgHeight = (pieChartRef.current.height * imgWidth) / pieChartRef.current.width;
          
          // Check if we need a new page
          if (yOffset + Math.max(imgHeight, 40) + 20 > pageHeight - 25) {
            pdf.addPage();
            yOffset = 20;
          }
          
          // Section header with accent bar
          pdf.setFillColor(34, 197, 94);
          pdf.rect(15, yOffset, 3, 6, 'F');
          pdf.setFontSize(11);
          pdf.setTextColor(40, 40, 40);
          pdf.setFont('helvetica', 'bold');
          pdf.text('2. Case Status Breakdown', 20, yOffset + 4);
          yOffset += 10;
          
          // Add description with key insights
          pdf.setFontSize(8);
          pdf.setFont('helvetica', 'normal');
          pdf.setTextColor(80, 80, 80);
          const totalCases = caseStatusData.reduce((sum, item) => sum + item.value, 0);
          const pendingCases = caseStatusData.find(d => d.label === 'Pending')?.value || 0;
          const treatedCases = caseStatusData.find(d => d.label === 'Treated')?.value || 0;
          const pendingPct = totalCases > 0 ? Math.round((pendingCases / totalCases) * 100) : 0;
          const treatedPct = totalCases > 0 ? Math.round((treatedCases / totalCases) * 100) : 0;
          const caseStatusDesc = `This doughnut chart categorizes all detected disease cases by their current status: Pending (cases awaiting treatment), Treated (cases that have received intervention), and Archived (closed or resolved cases). The percentages help track case management efficiency.\n\nKey Insights: Out of ${totalCases} total cases, ${pendingCases} (${pendingPct}%) are pending treatment, ${treatedCases} (${treatedPct}%) have been treated. ${pendingPct > 50 ? 'Action needed: High number of pending cases requires attention.' : 'Good progress on case management.'}`;
          const caseStatusLines = pdf.splitTextToSize(caseStatusDesc, pageWidth - 50);
          pdf.text(caseStatusLines, 20, yOffset);
          yOffset += (caseStatusLines.length * 3.5) + 5;
          
          const startY = yOffset;
          
          // Add pie chart on the left
          const chartX = 25;
          pdf.addImage(imgData, 'PNG', chartX, yOffset, imgWidth, imgHeight);
          
          // Add colored legend on the right
          const legendX = chartX + imgWidth + 15;
          let legendY = yOffset + 5;
          
          pdf.setFontSize(9);
          pdf.setFont('helvetica', 'normal');
          
          caseStatusData.forEach((status) => {
            // Color box
            const color = status.color;
            let r = 0, g = 0, b = 0;
            
            // Parse hex color to RGB
            if (color.startsWith('#')) {
              r = parseInt(color.slice(1, 3), 16);
              g = parseInt(color.slice(3, 5), 16);
              b = parseInt(color.slice(5, 7), 16);
            }
            
            pdf.setFillColor(r, g, b);
            pdf.rect(legendX, legendY - 2, 4, 4, 'F');
            
            // Label and value
            pdf.setTextColor(60, 60, 60);
            pdf.setFont('helvetica', 'bold');
            pdf.text(status.label, legendX + 6, legendY + 1);
            
            pdf.setFont('helvetica', 'normal');
            const percentage = Math.round((status.value / (caseStatusData.reduce((sum, item) => sum + item.value, 0) || 1)) * 100);
            pdf.text(`${status.value} (${percentage}%)`, legendX + 6, legendY + 6);
            
            legendY += 12;
          });
          
          yOffset = startY + Math.max(imgHeight, legendY - startY) + 12;
        } catch (error) {
          console.error('Error adding pie chart:', error);
        }
      }
      
      // Calculate insights for Disease Trends
      const trendData = getLineChartData(diseaseTrendsTimePeriod);
      const latestPeriodTotals = trendData.datasets.map(ds => ({
        disease: ds.label,
        count: ds.data[ds.data.length - 1] as number
      })).filter(d => d.count > 0).sort((a, b) => b.count - a.count);
      const trendingDisease = latestPeriodTotals.length > 0 ? latestPeriodTotals[0] : null;
      const diseaseTrendsDesc = `This line chart tracks the progression of each disease over time. The data points show the number of cases detected for each disease, helping identify trends, seasonal patterns, and potential outbreaks. Each line represents a different disease type.\n\nKey Insights: ${trendingDisease ? `In the most recent period, ${trendingDisease.disease} shows ${trendingDisease.count} cases, indicating current disease activity.` : 'No significant disease activity in recent period.'} Monitor trends to identify emerging outbreaks.`;
      
      addChartToPDF(
        lineChartRef.current, 
        `Disease Trends Over Time (${diseaseTrendsTimePeriod === 'day' ? 'Daily' : diseaseTrendsTimePeriod === 'week' ? 'Weekly' : diseaseTrendsTimePeriod === 'year' ? 'Yearly' : 'Monthly'})`, 
        3,
        diseaseTrendsDesc
      );
      
      // Calculate insights for System Performance
      const avgPerformance = Math.round(currentRadarData.data.reduce((sum, val) => sum + val, 0) / currentRadarData.data.length);
      const lowestMetric = currentRadarData.labels[currentRadarData.data.indexOf(Math.min(...currentRadarData.data))];
      const highestMetric = currentRadarData.labels[currentRadarData.data.indexOf(Math.max(...currentRadarData.data))];
      const performanceDesc = `This radar chart evaluates the overall effectiveness of the disease monitoring system across five key performance indicators: Detection Rate (accuracy of disease identification), Response Time (speed of intervention), Treatment Success (effectiveness of applied treatments), Prevention (early detection of mild cases), and Monitoring (data completeness and recent activity).\n\nKey Insights: Overall system performance is ${avgPerformance}%. Strongest area: ${highestMetric}. Area needing improvement: ${lowestMetric}. ${avgPerformance >= 70 ? 'System is performing well.' : 'System requires optimization.'}`;
      
      addChartToPDF(
        radarChartRef.current, 
        'System Performance Metrics', 
        4,
        performanceDesc
      );
      
      // Calculate insights for Total Scanned
      const areaData = getAreaChartData(totalScannedTimePeriod);
      const totalScanned = (areaData.datasets[0].data as number[]).reduce((sum, val) => sum + val, 0);
      const peakValue = Math.max(...(areaData.datasets[0].data as number[]));
      const peakIndex = (areaData.datasets[0].data as number[]).indexOf(peakValue);
      const peakPeriod = areaData.labels[peakIndex];
      const totalScannedDesc = `This area chart displays the cumulative total of all disease cases detected over the selected time period. The shaded area represents the volume of disease activity, helping visualize overall disease pressure and identify peak periods of infection across all disease types.\n\nKey Insights: ${totalScanned} total disease cases scanned across all periods. Peak activity occurred in ${peakPeriod} with ${peakValue} cases. ${peakValue > 0 ? 'This indicates a period of high disease pressure requiring focused intervention.' : 'Disease activity is currently low.'}`;
      
      addChartToPDF(
        areaChartRef.current, 
        `Total Scanned Diseases (${totalScannedTimePeriod === 'day' ? 'Daily' : totalScannedTimePeriod === 'week' ? 'Weekly' : totalScannedTimePeriod === 'year' ? 'Yearly' : 'Monthly'})`, 
        5,
        totalScannedDesc
      );

      // Add summary data tables on new page
      pdf.addPage();
      yOffset = 20;
      
      // Disease Distribution Table with professional header
      pdf.setFillColor(34, 197, 94);
      pdf.rect(15, yOffset, 3, 6, 'F');
      pdf.setFontSize(11);
      pdf.setTextColor(40, 40, 40);
      pdf.setFont('helvetica', 'bold');
      pdf.text('6. Disease Distribution Summary', 20, yOffset + 4);
      yOffset += 10;
      
      const diseaseData = getDiseaseData();
      const totalDiseased = filteredScans.filter(s => s.diseaseName !== 'Healthy').length || 1;
      
      const diseaseTableData = diseaseData.map(disease => {
        const count = Math.round((disease.percentage / 100) * totalDiseased);
        return [disease.name, `${disease.percentage}%`, count.toString()];
      });
      
      autoTable(pdf, {
        head: [['Disease Name', 'Percentage', 'Count']],
        body: diseaseTableData,
        startY: yOffset,
        theme: 'grid',
        headStyles: {
          fillColor: [34, 197, 94],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 9,
        },
        styles: {
          fontSize: 9,
          cellPadding: 2.5,
        },
        alternateRowStyles: {
          fillColor: [248, 250, 252],
        },
      });
      
      yOffset = (pdf as any).lastAutoTable.finalY + 12;
      
      // High-Risk Areas Table
      if (yOffset > pageHeight - 50) {
        pdf.addPage();
        yOffset = 20;
      }
      
      pdf.setFillColor(34, 197, 94);
      pdf.rect(15, yOffset, 3, 6, 'F');
      pdf.setFontSize(11);
      pdf.setFont('helvetica', 'bold');
      pdf.text('7. Affected Areas by Barangay', 20, yOffset + 4);
      yOffset += 10;
      
      const barangayData = getBarangayData();
      const barangayTableData = barangayData.map((barangay, index) => {
        const totalInfected = filteredScans.filter(s => s.diseaseName !== 'Healthy').length;
        const count = Math.round((barangay.percentage / 100) * totalInfected);
        const priority = barangay.percentage > 20 ? 'Critical' : barangay.percentage > 10 ? 'High' : 'Moderate';
        return [(index + 1).toString(), barangay.name, `${barangay.percentage}%`, count.toString(), priority];
      });
      
      autoTable(pdf, {
        head: [['Rank', 'Barangay', 'Infection Rate', 'Cases', 'Priority']],
        body: barangayTableData,
        startY: yOffset,
        theme: 'grid',
        headStyles: {
          fillColor: [239, 68, 68],
          textColor: 255,
          fontStyle: 'bold',
          fontSize: 9,
        },
        styles: {
          fontSize: 8,
          cellPadding: 2,
        },
        alternateRowStyles: {
          fillColor: [254, 242, 242],
        },
        columnStyles: {
          0: { cellWidth: 15 },
          1: { cellWidth: 'auto' },
          2: { cellWidth: 25 },
          3: { cellWidth: 20 },
          4: { cellWidth: 25 }
        }
      });
      
      yOffset = (pdf as any).lastAutoTable.finalY + 15;

      // Add professional footer to all pages
      const pageCount = pdf.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        pdf.setPage(i);
        
        // Footer line
        pdf.setDrawColor(200, 200, 200);
        pdf.line(15, pageHeight - 15, pageWidth - 15, pageHeight - 15);
        
        // Footer text
        pdf.setFontSize(8);
        pdf.setTextColor(120, 120, 120);
        pdf.setFont('helvetica', 'normal');
        pdf.text('RiceCue - FITS Tayabas City', 15, pageHeight - 10);
        pdf.text(
          `Page ${i} of ${pageCount}`,
          pageWidth / 2,
          pageHeight - 10,
          { align: 'center' }
        );
        pdf.text(formattedDate, pageWidth - 15, pageHeight - 10, { align: 'right' });
      }

      pdf.save(`RiceCue_Comprehensive_Report_${new Date().toISOString().split('T')[0]}.pdf`);
      setShowDownloadMenu(false);
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('Error generating PDF. Please try again.');
    }
  };

  // Download summary report as CSV
  const downloadSummaryCSV = () => {
    const diseaseData = getDiseaseData();
    const totalDiseased = filteredScans.filter(s => s.diseaseName !== 'Healthy').length || 0;
    const barangayData = getBarangayData();
    const caseStatusData = getCaseStatusData();
    const radarData = getRadarData();
    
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
    
    let csvContent = '"========================================"\n';
    csvContent += '"RiceCue - FITS Tayabas City"\n';
    csvContent += '"EXECUTIVE SUMMARY REPORT"\n';
    csvContent += '"========================================"\n';
    csvContent += '\n';
    
    csvContent += `"Report Generated:","${formattedDate} at ${formattedTime}"\n`;
    csvContent += `"Analysis Period:","Multiple time ranges"\n`;
    csvContent += `"Total Disease Cases:","${totalDiseased}"\n`;
    
    if (filters.startDate || filters.endDate) {
      csvContent += `"Date Range:","${filters.startDate || 'Start'} to ${filters.endDate || 'End'}"\n`;
    }
    
    csvContent += '\n';
    csvContent += '"========================================"\n';
    csvContent += '"1. DISEASE DISTRIBUTION ANALYSIS"\n';
    csvContent += '"========================================"\n';
    csvContent += '\n';
    csvContent += '"Disease Name","Percentage","Case Count","Risk Level"\n';
    diseaseData.forEach(d => {
      const count = Math.round((d.percentage / 100) * totalDiseased);
      const riskLevel = d.percentage > 30 ? 'High' : d.percentage > 15 ? 'Medium' : 'Low';
      csvContent += `"${d.name}",${d.percentage}%,${count},${riskLevel}\n`;
    });
    
    csvContent += '\n';
    csvContent += '"========================================"\n';
    csvContent += '"2. CASE STATUS BREAKDOWN"\n';
    csvContent += '"========================================"\n';
    csvContent += '\n';
    csvContent += '"Status","Count","Percentage"\n';
    const totalCases = caseStatusData.reduce((sum, item) => sum + item.value, 0) || 1;
    caseStatusData.forEach(d => {
      const percentage = Math.round((d.value / totalCases) * 100);
      csvContent += `"${d.label}","${d.value}","${percentage}%"\n`;
    });
    
    csvContent += '\n';
    csvContent += '"========================================"\n';
    csvContent += '"3. AFFECTED AREAS BY BARANGAY"\n';
    csvContent += '"========================================"\n';
    csvContent += '\n';
    csvContent += '"Rank","Barangay","Infection Rate","Case Count","Priority Level"\n';
    barangayData.forEach((d, index) => {
      const priority = d.percentage > 20 ? 'Critical' : d.percentage > 10 ? 'High' : 'Moderate';
      const count = Math.round((d.percentage / 100) * totalDiseased);
      csvContent += `"${index + 1}","${d.name}","${d.percentage}%","${count}","${priority}"\n`;
    });
    
    csvContent += '\n';
    csvContent += '"========================================"\n';
    csvContent += '"4. SYSTEM PERFORMANCE METRICS"\n';
    csvContent += '"========================================"\n';
    csvContent += '\n';
    csvContent += '"Metric","Score (out of 100)","Performance Rating"\n';
    radarData.labels.forEach((label, index) => {
      const score = radarData.data[index];
      const rating = score >= 80 ? 'Excellent' : score >= 60 ? 'Good' : score >= 40 ? 'Fair' : 'Needs Improvement';
      csvContent += `"${label}","${score}","${rating}"\n`;
    });
    
    csvContent += '\n';
    csvContent += '"========================================"\n';
    csvContent += '"END OF REPORT"\n';
    csvContent += '"========================================"\n';
    csvContent += '\n';
    csvContent += '"Note: This report is generated automatically by RiceCue System."\n';
    csvContent += '"For inquiries, please contact your system administrator."\n';
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `RiceCue_Executive_Summary_${new Date().toISOString().split('T')[0]}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setShowDownloadMenu(false);
  };

  // Calculate case status data from filtered scans
  const getCaseStatusData = () => {
    // Group all status variations into standard categories
    const pending = filteredScans.filter(s => 
      s.status === 'pending' || s.status === 'Pending'
    ).length;
    
    const treated = filteredScans.filter(s => 
      s.status === 'treated' || s.status === 'Treated' || 
      s.status === 'completed' || s.status === 'Completed'
    ).length;
    
    const archived = filteredScans.filter(s => 
      s.status === 'archived' || s.status === 'Archived' || 
      s.status === 'archive' || s.status === 'Archive' ||
      s.status === 'closed' || s.status === 'Closed'
    ).length;

    return [
      { label: 'Pending', value: pending, color: '#F7A36B' },
      { label: 'Treated', value: treated, color: '#A8D386' },
      { label: 'Archived', value: archived, color: '#6B7280' },
    ];
  };

 // Calculate disease distribution data from filtered scans
 const getDiseaseData = () => {
  const diseaseCounts: { [key: string]: number } = {};
  
  filteredScans.forEach(scan => {
    if (scan.diseaseName && scan.diseaseName !== 'Healthy') {
      diseaseCounts[scan.diseaseName] = (diseaseCounts[scan.diseaseName] || 0) + 1;
    }
  });
  
  // Calculate total diseased scans (excluding Healthy)
  const totalDiseasedScans = Object.values(diseaseCounts).reduce((sum, count) => sum + count, 0) || 1;
  
  return Object.entries(diseaseCounts)
    .map(([name, count]) => ({
      name,
      percentage: Math.round((count / totalDiseasedScans) * 100),
      color: diseaseColors[name] || '#6B7280'
    }))
    .sort((a, b) => b.percentage - a.percentage);
};

  // Calculate barangay infection data from filtered scans
  const getBarangayData = () => {
    const barangayCounts: { [key: string]: number } = {};
    
    filteredScans.forEach(scan => {
      if (scan.barangay && scan.diseaseName !== 'Healthy') {
        barangayCounts[scan.barangay] = (barangayCounts[scan.barangay] || 0) + 1;
      }
    });

    const totalInfectedCases = Object.values(barangayCounts).reduce((sum, c) => sum + c, 0) || 1;

    return Object.entries(barangayCounts)
      .map(([name, count]) => ({
        name,
        percentage: Math.round((count / totalInfectedCases) * 100)
      }))
      .sort((a, b) => b.percentage - a.percentage);
  };

  // Helper function to get time period labels and data structure
  const getTimePeriodStructure = (period: 'day' | 'week' | 'month' | 'year') => {
    const currentDate = new Date();
    const currentYear = currentDate.getFullYear();
    
    if (period === 'day') {
      // Last 7 days
      const labels: string[] = [];
      for (let i = 6; i >= 0; i--) {
        const date = new Date(currentDate);
        date.setDate(date.getDate() - i);
        labels.push(`${date.getMonth() + 1}/${date.getDate()}`);
      }
      return { labels, periods: 7 };
    } else if (period === 'week') {
      // Last 5 weeks - sequential numbering
      const labels: string[] = [];
      for (let i = 1; i <= 5; i++) {
        labels.push(`Week ${i}`);
      }
      return { labels, periods: 5 };
    } else if (period === 'year') {
      // Last 4 years (3 years before + current year)
      const labels: string[] = [];
      for (let i = 3; i >= 0; i--) {
        labels.push((currentYear - i).toString());
      }
      return { labels, periods: 4 };
    } else {
      // Default: months
      return { 
        labels: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
        periods: 12 
      };
    }
  };

  // Helper function to get period index for a date
  const getPeriodIndex = (date: Date, period: 'day' | 'week' | 'month' | 'year') => {
    const currentDate = new Date();
    const currentYear = currentDate.getFullYear();
    
    if (period === 'day') {
      // Calculate days back from current day
      const diffTime = currentDate.getTime() - date.getTime();
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      return 6 - diffDays; // Reverse index (most recent = 6)
    } else if (period === 'week') {
      // Calculate weeks back from current week
      const diffTime = currentDate.getTime() - date.getTime();
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      const weeksBack = Math.floor(diffDays / 7);
      return 4 - weeksBack; // Reverse index (most recent = 4)
    } else if (period === 'year') {
      const year = date.getFullYear();
      const startYear = currentYear - 3;
      const yearIndex = year - startYear;
      return yearIndex;
    } else {
      // Month
      return date.getMonth();
    }
  };

  // Calculate disease distribution by time period from filtered scans
  const getMonthlyData = (period: 'day' | 'week' | 'month' | 'year') => {
    const diseases = ['Bacterial Leaf Blight', 'Brown Spot', 'Tungro', 'Sheath Blight', 'Rice Blast'];
    const { labels, periods } = getTimePeriodStructure(period);
    
    const periodData: { [disease: string]: number[] } = {};
    diseases.forEach(disease => {
      periodData[disease] = new Array(periods).fill(0);
    });

    filteredScans.forEach(scan => {
      if (scan.diseaseName !== 'Healthy') {
        const date = new Date(scan.dateScanned);
        const periodIndex = getPeriodIndex(date, period);
        
        if (periodData[scan.diseaseName] && periodIndex >= 0 && periodIndex < periods) {
          periodData[scan.diseaseName][periodIndex]++;
        }
      }
    });

    return {
      labels,
      datasets: diseases.map(disease => ({
        label: disease,
        data: periodData[disease],
        backgroundColor: diseaseColors[disease],
      }))
    };
  };

  // Calculate line chart data from filtered scans
  const getLineChartData = (period: 'day' | 'week' | 'month' | 'year') => {
    const diseases = ['Bacterial Leaf Blight', 'Brown Spot', 'Tungro', 'Sheath Blight', 'Rice Blast'];
    const { labels, periods } = getTimePeriodStructure(period);
    
    const periodData: { [disease: string]: number[] } = {};
    diseases.forEach(disease => {
      periodData[disease] = new Array(periods).fill(0);
    });

    filteredScans.forEach(scan => {
      if (scan.diseaseName !== 'Healthy') {
        const date = new Date(scan.dateScanned);
        const periodIndex = getPeriodIndex(date, period);
        
        if (periodData[scan.diseaseName] && periodIndex >= 0 && periodIndex < periods) {
          periodData[scan.diseaseName][periodIndex]++;
        }
      }
    });

    return {
      labels,
      datasets: diseases.map(disease => ({
        label: disease,
        data: periodData[disease],
        borderColor: diseaseColors[disease],
        backgroundColor: diseaseColors[disease] + '1A',
        tension: 0.4,
        borderWidth: 2.5,
        pointRadius: 4,
        pointBackgroundColor: diseaseColors[disease],
        pointBorderColor: '#fff',
        pointBorderWidth: 2,
        pointHoverRadius: 8,
        pointHoverBackgroundColor: diseaseColors[disease],
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 3,
      }))
    };
  };

  // Calculate area chart data from filtered scans
  const getAreaChartData = (period: 'day' | 'week' | 'month' | 'year') => {
    const { labels, periods } = getTimePeriodStructure(period);
    const periodCounts = new Array(periods).fill(0);

    filteredScans.forEach(scan => {
      if (scan.diseaseName !== 'Healthy') {
        const date = new Date(scan.dateScanned);
        const periodIndex = getPeriodIndex(date, period);
        
        if (periodIndex >= 0 && periodIndex < periods) {
          periodCounts[periodIndex]++;
        }
      }
    });

    return {
      labels,
      datasets: [{
        label: 'Total Scanned Diseases',
        data: periodCounts,
        borderColor: '#4DB6AC',
        backgroundColor: 'rgba(77, 182, 172, 0.6)',
        tension: 0.4,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 5,
        pointHoverBackgroundColor: '#4DB6AC',
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2,
        fill: true,
      }]
    };
  };

  // Calculate radar data from filtered scans
  const getRadarData = () => {
    const baseScans = filteredScans.filter(s => s.diseaseName !== 'Healthy');
    const total = baseScans.length || 1;
    const treated = baseScans.filter(s => 
      s.status === 'treated' || s.status === 'Treated' || 
      s.status === 'completed' || s.status === 'Completed'
    ).length;
    const detected = baseScans.filter(s => s.diseaseName !== 'Unknown').length;
    
    // Calculate Response Time (average days from scan to treatment)
    const responseTimeData = baseScans.filter(s => 
      s.status === 'treated' || s.status === 'Treated' || 
      s.status === 'completed' || s.status === 'Completed'
    );
    
    let avgResponseTime = 0;
    if (responseTimeData.length > 0) {
      const responseTimes = responseTimeData.map(scan => {
        // Assuming we have a treatment date field, or we can estimate based on status change
        // For now, we'll use a simple calculation based on scan date
        const scanDate = new Date(scan.dateScanned);
        const currentDate = new Date();
        const daysDiff = Math.floor((currentDate.getTime() - scanDate.getTime()) / (1000 * 60 * 60 * 24));
        return Math.min(daysDiff, 30); // Cap at 30 days for realistic calculation
      });
      avgResponseTime = responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length;
    }
    
    // Response Time Score: Better score for faster response (inverse relationship)
    const responseTimeScore = avgResponseTime > 0 ? Math.max(0, Math.min(100, 100 - (avgResponseTime * 3))) : 75;
    
    // Calculate Prevention Score (based on early detection of mild cases)
    const mildCases = baseScans.filter(s => s.severity === 'mild').length;
    const preventionScore = total > 0 ? Math.round((mildCases / total) * 100) : 65;
    
    // Calculate Monitoring Score (based on data completeness and recent activity)
    const recentScans = baseScans.filter(s => {
      const scanDate = new Date(s.dateScanned);
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      return scanDate >= thirtyDaysAgo;
    }).length;
    
    const completeDataScans = baseScans.filter(s => 
      s.latitude && s.longitude && s.barangay
    ).length;
    
    const dataCompleteness = total > 0 ? (completeDataScans / total) * 50 : 0;
    const recentActivity = total > 0 ? (recentScans / total) * 50 : 0;
    const monitoringScore = Math.min(100, Math.max(0, Math.round(dataCompleteness + recentActivity)));
    
    return {
      labels: ['Detection Rate', 'Response Time', 'Treatment Success', 'Prevention', 'Monitoring'],
      data: [
        Math.round((detected / total) * 100),
        Math.round(responseTimeScore),
        Math.round((treated / total) * 100),
        Math.round(preventionScore),
        Math.round(monitoringScore),
      ]
    };
  };

  const caseStatusData = getCaseStatusData();
  const diseaseData = getDiseaseData();
  const barangayData = getBarangayData();
  const monthlyData = getMonthlyData(diseaseDistTimePeriod);
  const lineChartData = getLineChartData(diseaseTrendsTimePeriod);
  const areaChartData = getAreaChartData(totalScannedTimePeriod);
  const radarData = getRadarData();

  useEffect(() => {
    if (loading || filteredScans.length === 0) return;

    // Debounce chart updates to avoid excessive re-renders
    const timeoutId = setTimeout(() => {
      // Bar Chart
      if (barChartRef.current) {
        if (barChartInstance.current) {
          barChartInstance.current.destroy();
        }
        
        const ctx = barChartRef.current.getContext('2d');
        if (ctx) {
          barChartInstance.current = new ChartJS(ctx, {
          type: 'bar',
          data: monthlyData,
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              datalabels: {
                display: false
              },
              legend: {
                display: true,
                position: 'bottom',
                labels: {
                  padding: 15,
                  font: {
                    size: 11
                  },
                  usePointStyle: true,
                  pointStyle: 'circle',
                }
              },
              tooltip: {
                backgroundColor: 'rgba(0, 0, 0, 0.8)',
                padding: 12,
                cornerRadius: 8,
                callbacks: {
                  title: function(context) {
                    return context[0].label;
                  },
                  label: function(context) {
                    return `${context.dataset.label}: ${context.parsed.y} cases`;
                  }
                }
              }
            },
            scales: {
              x: {
                stacked: false,
                grid: {
                  display: false
                },
                ticks: {
                  font: {
                    size: 11
                  }
                }
              },
              y: {
                stacked: false,
                beginAtZero: true,
                grid: {
                  color: 'rgba(0, 0, 0, 0.05)',
                },
                ticks: {
                  font: {
                    size: 11
                  },
                  stepSize: 1,
                  callback: function(value: string | number) {
                    const numValue = typeof value === 'string' ? parseFloat(value) : value;
                    if (Math.floor(numValue) === numValue) {
                      return numValue;
                    }
                  }
                }
              }
            }
          }
        });
      }
    }

    // Pie Chart
    if (pieChartRef.current) {
      if (pieChartInstance.current) {
        pieChartInstance.current.destroy();
      }
      
      const ctx = pieChartRef.current.getContext('2d');
      if (ctx) {
        pieChartInstance.current = new ChartJS(ctx, {
          type: 'doughnut',
          data: {
            labels: caseStatusData.map(d => d.label),
            datasets: [{
              data: caseStatusData.map(d => d.value),
              backgroundColor: caseStatusData.map(d => d.color),
              borderColor: '#ffffff',
              borderWidth: 3,
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            cutout: '70%',
            plugins: {
              datalabels: {
                display: false
              },
              legend: {
                display: false
              },
              tooltip: {
                backgroundColor: 'rgba(0, 0, 0, 0.8)',
                padding: 12,
                cornerRadius: 8,
                callbacks: {
                  label: function(context) {
                    const label = context.label || '';
                    const value = context.parsed || 0;
                    const total = caseStatusData.reduce((sum, item) => sum + item.value, 0);
                    const percentage = total > 0 ? Math.round((value / total) * 100) : 0;
                    return `${label}: ${value} (${percentage}%)`;
                  }
                }
              }
            }
          }
        });
      }
    }

    // Radar Chart
    if (radarChartRef.current) {
      if (radarChartInstance.current) {
        radarChartInstance.current.destroy();
      }
      
      const ctx = radarChartRef.current.getContext('2d');
      if (ctx) {
        radarChartInstance.current = new ChartJS(ctx, {
          type: 'radar',
          data: {
            labels: radarData.labels,
            datasets: [{
              label: 'Performance Metrics',
              data: radarData.data,
              backgroundColor: 'rgba(34, 197, 94, 0.2)',
              borderColor: 'rgba(34, 197, 94, 1)',
              borderWidth: 2,
              pointBackgroundColor: 'rgba(34, 197, 94, 1)',
              pointBorderColor: '#fff',
              pointHoverBackgroundColor: '#fff',
              pointHoverBorderColor: 'rgba(34, 197, 94, 1)',
              pointRadius: 4,
              pointHoverRadius: 6,
            }]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              r: {
                beginAtZero: true,
                max: 100,
                ticks: {
                  stepSize: 20,
                  font: {
                    size: 10
                  }
                },
                grid: {
                  color: 'rgba(0, 0, 0, 0.1)',
                },
                pointLabels: {
                  font: {
                    size: 11,
                    weight: 'bold'
                  }
                }
              }
            },
            plugins: {
              datalabels: {
                display: false
              },
              legend: {
                display: false
              },
              tooltip: {
                backgroundColor: 'rgba(0, 0, 0, 0.8)',
                padding: 12,
                cornerRadius: 8,
                callbacks: {
                  label: function(context) {
                    return `${context.label}: ${context.parsed.r}%`;
                  }
                }
              }
            }
          }
        });
      }
    }

    // Line Chart
    if (lineChartRef.current) {
      if (lineChartInstance.current) {
        lineChartInstance.current.destroy();
      }
      
      const ctx = lineChartRef.current.getContext('2d');
      if (ctx) {
        lineChartInstance.current = new ChartJS(ctx, {
          type: 'line',
          data: lineChartData,
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
              mode: 'index',
              intersect: false,
            },
            plugins: {
              legend: {
                display: true,
                position: 'bottom',
                align: 'center',
                labels: {
                  padding: 15,
                  font: {
                    size: 11,
                    weight: 'bold'
                  },
                  usePointStyle: true,
                  pointStyle: 'circle',
                  boxWidth: 8,
                  boxHeight: 8,
                }
              },
              tooltip: {
                backgroundColor: 'rgba(0, 0, 0, 0.8)',
                padding: 12,
                cornerRadius: 8,
                callbacks: {
                  title: function(context) {
                    return context[0].label;
                  },
                  label: function(context) {
                    return `${context.dataset.label}: ${context.parsed.y} cases`;
                  }
                }
              },
              datalabels: {
                display: function(context) {
                  return context.dataset.data[context.dataIndex] > 0;
                },
                color: function(context) {
                  return context.dataset.borderColor as string;
                },
                font: {
                  weight: 'bold',
                  size: 10
                },
                anchor: 'end',
                align: 'top',
                offset: 4,
                formatter: function(value) {
                  return value;
                }
              }
            },
            scales: {
              x: {
                grid: {
                  display: false
                },
                ticks: {
                  font: {
                    size: 11
                  }
                }
              },
              y: {
                beginAtZero: true,
                grid: {
                  color: 'rgba(0, 0, 0, 0.05)',
                },
                ticks: {
                  font: {
                    size: 11
                  },
                  stepSize: 1,
                  callback: function(value: string | number) {
                    const numValue = typeof value === 'string' ? parseFloat(value) : value;
                    if (Math.floor(numValue) === numValue) {
                      return numValue;
                    }
                  }
                }
              }
            }
          }
        });
      }
    }

    // Area Chart
    if (areaChartRef.current) {
      if (areaChartInstance.current) {
        areaChartInstance.current.destroy();
      }
      
      const ctx = areaChartRef.current.getContext('2d');
      if (ctx) {
        areaChartInstance.current = new ChartJS(ctx, {
          type: 'line',
          data: areaChartData,
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: {
              mode: 'index',
              intersect: false,
            },
            plugins: {
              datalabels: {
                display: function(context) {
                  return context.dataset.data[context.dataIndex] > 0;
                },
                color: '#4DB6AC',
                font: {
                  weight: 'bold',
                  size: 10
                },
                anchor: 'end',
                align: 'top',
                offset: 4,
                formatter: function(value) {
                  return value;
                }
              },
              legend: {
                display: false
              },
              tooltip: {
                backgroundColor: 'rgba(0, 0, 0, 0.8)',
                padding: 12,
                cornerRadius: 8,
                callbacks: {
                  title: function(context) {
                    return context[0].label;
                  },
                  label: function(context) {
                    return `Total Scanned: ${context.parsed.y}`;
                  }
                }
              }
            },
            scales: {
              x: {
                grid: {
                  display: false
                },
                ticks: {
                  font: {
                    size: 11
                  }
                }
              },
              y: {
                beginAtZero: true,
                grid: {
                  color: 'rgba(0, 0, 0, 0.05)',
                },
                ticks: {
                  font: {
                    size: 11
                  },
                  stepSize: 1,
                  callback: function(value: string | number) {
                    const numValue = typeof value === 'string' ? parseFloat(value) : value;
                    if (Math.floor(numValue) === numValue) {
                      return numValue;
                    }
                  }
                }
              }
            }
          }
        });
      }
    }

    }, 300); // 300ms debounce

    return () => {
      clearTimeout(timeoutId);
      if (barChartInstance.current) barChartInstance.current.destroy();
      if (pieChartInstance.current) pieChartInstance.current.destroy();
      if (radarChartInstance.current) radarChartInstance.current.destroy();
      if (lineChartInstance.current) lineChartInstance.current.destroy();
      if (areaChartInstance.current) areaChartInstance.current.destroy();
    };
  }, [loading, filteredScans, diseaseDistTimePeriod, diseaseTrendsTimePeriod, totalScannedTimePeriod]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6 text-white animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Reports</h1>
              <p className="text-sm sm:text-base text-gray-600">
                {geocodingProgress > 0 ? `Processing locations... ${geocodingProgress}%` : 'Loading data...'}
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

  return (
    <div className="space-y-6">
      {/* Reports Header */}
      <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
        <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
          <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
            <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Reports</h1>
            <p className="text-sm sm:text-base text-gray-600">Comprehensive reports dashboard for rice disease monitoring</p>
          </div>
        </div>
        <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
      </div>

      {/* Filter and Export Controls */}
      <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4">
        <div className="flex flex-row flex-wrap items-center justify-between gap-3">
          {/* Advanced Filter Button */}
          <button
            onClick={() => setShowFilterPanel(!showFilterPanel)}
            className={`flex items-center justify-center gap-2 px-4 sm:px-5 py-2 rounded-xl font-medium text-xs sm:text-sm transition-all duration-200 ${
              hasActiveFilters()
                ? 'bg-gradient-to-r from-green-500 to-green-600 text-white shadow-md'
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
                      <div className="font-medium">Export Disease Data (CSV)</div>
                      <div className="text-xs text-gray-500">All disease records with details</div>
                    </div>
                  </button>
                  
                  <button
                    onClick={downloadSummaryCSV}
                    className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                  >
                    <FileDown className="w-4 h-4 text-blue-600" />
                    <div>
                      <div className="font-medium">Export Summary (CSV)</div>
                      <div className="text-xs text-gray-500">Statistics & all barangays</div>
                    </div>
                  </button>
                  
                  <button
                    onClick={downloadPDF}
                    className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                  >
                    <FileDown className="w-4 h-4 text-red-600" />
                    <div>
                      <div className="font-medium">Export Report (PDF)</div>
                      <div className="text-xs text-gray-500">Charts, tables & all areas</div>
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
                    onChange={(e) => setFilters(prev => ({ ...prev, startDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-600 mb-1 block">End Date</label>
                  <input
                    type="date"
                    value={filters.endDate}
                    max={new Date().toISOString().split('T')[0]}
                    onChange={(e) => setFilters(prev => ({ ...prev, endDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Disease Filter */}
            <div className="space-y-3">
              <label className="text-sm font-semibold text-gray-700">Disease Type</label>
              <div className="flex flex-wrap gap-2">
                {uniqueDiseases.filter(disease => disease !== 'Healthy').map(disease => (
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
                {uniqueSeverity.map(severity => (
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
                {uniqueBarangays.slice(0, 20).map(barangay => (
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
          </div>
        </div>
      )}

      {/* Bar Chart and Pie Chart side-by-side on desktop */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Bar Chart */}
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm sm:text-base font-semibold text-gray-700">
              Disease Distribution
            </h3>
            <select
              value={diseaseDistTimePeriod}
              onChange={(e) => setDiseaseDistTimePeriod(e.target.value as 'day' | 'week' | 'month' | 'year')}
              className="px-3 py-1.5 text-xs sm:text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white"
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </div>
          <div className="h-80 sm:h-96">
            {filteredScans.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-500">
                <p>No data available</p>
              </div>
            ) : (
              <canvas ref={barChartRef}></canvas>
            )}
          </div>
        </div>

        {/* Pie Chart + Legend */}
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4 sm:p-5">
          <h3 className="text-sm sm:text-base font-semibold text-gray-700 mb-4">Case Status Breakdown</h3>
          <div className="h-80 sm:h-96 flex flex-col lg:flex-row gap-4 items-center justify-center">
            {filteredScans.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-500">
                <p>No data available</p>
              </div>
            ) : (
              <>
                <div className="relative w-full lg:flex-1 max-w-[280px] sm:max-w-xs lg:max-w-sm h-48 sm:h-64 lg:h-full flex items-center justify-center">
                  <canvas ref={pieChartRef}></canvas>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-xl sm:text-2xl font-bold text-gray-800">
                      {caseStatusData.reduce((sum, item) => sum + item.value, 0)}
                    </span>
                    <span className="text-xs sm:text-sm text-gray-500">Total Cases</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 lg:flex lg:flex-col gap-x-6 gap-y-2 lg:gap-2 justify-center w-full lg:w-auto px-4 lg:px-0">
                  {caseStatusData.map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <div className="w-3 h-3 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }}></div>
                      <span className="text-xs sm:text-sm text-gray-700 whitespace-nowrap">{item.label}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Line Chart - Disease Trends */}
      <div className="bg-white rounded-xl shadow border border-gray-200 p-4 sm:p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm sm:text-base font-semibold text-gray-700">
            Disease Trends Over Time
          </h3>
          <select
            value={diseaseTrendsTimePeriod}
            onChange={(e) => setDiseaseTrendsTimePeriod(e.target.value as 'day' | 'week' | 'month' | 'year')}
            className="px-3 py-1.5 text-xs sm:text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white"
          >
            <option value="day">Daily</option>
            <option value="week">Weekly</option>
            <option value="month">Monthly</option>
            <option value="year">Yearly</option>
          </select>
        </div>
        <div className="h-80 sm:h-96">
          {filteredScans.length === 0 ? (
            <div className="flex items-center justify-center h-full text-gray-500">
              <p>No data available</p>
            </div>
          ) : (
            <canvas ref={lineChartRef}></canvas>
          )}
        </div>
      </div>

      {/* Radar Chart and Area Chart side-by-side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Radar Chart */}
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4 sm:p-5">
          <h3 className="text-sm sm:text-base font-semibold text-gray-700 mb-4">System Performance Metrics</h3>
          <div className="h-80 flex items-center justify-center">
            {filteredScans.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-500">
                <p>No data available</p>
              </div>
            ) : (
              <div className="w-full max-w-md h-full">
                <canvas ref={radarChartRef}></canvas>
              </div>
            )}
          </div>
        </div>

        {/* Area Chart - Total Scanned Diseases */}
        <div className="bg-white rounded-xl shadow border border-gray-200 p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm sm:text-base font-semibold text-gray-700">
              Total Scanned Diseases
            </h3>
            <select
              value={totalScannedTimePeriod}
              onChange={(e) => setTotalScannedTimePeriod(e.target.value as 'day' | 'week' | 'month' | 'year')}
              className="px-3 py-1.5 text-xs sm:text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent bg-white"
            >
              <option value="day">Daily</option>
              <option value="week">Weekly</option>
              <option value="month">Monthly</option>
              <option value="year">Yearly</option>
            </select>
          </div>
          <div className="h-80">
            {filteredScans.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-500">
                <p>No data available</p>
              </div>
            ) : (
              <canvas ref={areaChartRef}></canvas>
            )}
          </div>
        </div>
      </div>

      {/* Diseases & Barangays */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
        <div className="bg-white rounded-2xl shadow p-4 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm sm:text-base font-semibold text-gray-800">
              Common Rice Leaf Diseases
            </h3>
            {diseaseData.length > 3 && (
              <button
                onClick={() => setShowAllDiseases(!showAllDiseases)}
                className="text-xs sm:text-sm font-medium text-green-600 hover:text-green-700 transition-colors"
              >
                {showAllDiseases ? 'Show Less' : 'See All'}
              </button>
            )}
          </div>
          <div className="space-y-3">
            {diseaseData.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">No disease data available</p>
            ) : (
              diseaseData.slice(0, showAllDiseases ? diseaseData.length : 3).map((disease, i) => (
                <div key={i} className="flex items-center gap-3 sm:gap-4 p-3 bg-gray-50 rounded-xl">
                  <div
                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: disease.color + "20" }}
                  >
                    <div className="w-3 h-3 sm:w-4 sm:h-4 rounded-full" style={{ backgroundColor: disease.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-gray-700 mb-1 truncate">{disease.name}</p>
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div
                        className="h-2 rounded-full"
                        style={{ width: `${disease.percentage}%`, backgroundColor: disease.color }}
                      />
                    </div>
                  </div>
                  <span className="text-xs sm:text-sm font-bold flex-shrink-0" style={{ color: disease.color }}>
                    {disease.percentage}%
                  </span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow p-4 sm:p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm sm:text-base font-semibold text-gray-800">High-Risk Areas</h3>
            {barangayData.length > 3 && (
              <button
                onClick={() => setShowAllBarangays(!showAllBarangays)}
                className="text-xs sm:text-sm font-medium text-green-600 hover:text-green-700 transition-colors"
              >
                {showAllBarangays ? 'Show Less' : 'See All'}
              </button>
            )}
          </div>
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {barangayData.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">No barangay data available</p>
            ) : (
              barangayData.slice(0, showAllBarangays ? barangayData.length : 3).map((item, i) => (
                <div key={i} className="flex items-center gap-3 sm:gap-4 p-3 bg-gray-50 rounded-xl">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-red-100 flex-shrink-0">
                    <div className="w-3 h-3 sm:w-4 sm:h-4 rounded-full bg-red-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-gray-700 mb-1">{item.name}</p>
                    <div className="w-full bg-gray-200 rounded-full h-2">
                      <div className="h-2 rounded-full bg-red-500" style={{ width: `${item.percentage}%` }} />
                    </div>
                  </div>
                  <span className="text-xs sm:text-sm font-bold text-red-600 flex-shrink-0">{item.percentage}%</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Reports;
