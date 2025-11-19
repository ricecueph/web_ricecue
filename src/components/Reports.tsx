import React, { useEffect, useRef, useState } from 'react';
import { TrendingUp, Download, Filter, X, Calendar, FileDown, ChevronDown, ChevronUp } from 'lucide-react';
import * as Chart from 'chart.js';
import { Firestore, collectionGroup, getDocs, query } from 'firebase/firestore';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

// Register Chart.js components
const { Chart: ChartJS, registerables } = Chart;
ChartJS.register(...registerables);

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

// Reverse geocoding function
const reverseGeocode = async (lat: number, lng: number): Promise<string> => {
  try {
    const response = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      {
        headers: {
          'User-Agent': 'RiceCueApp/1.0'
        }
      }
    );
    
    if (!response.ok) {
      throw new Error('Geocoding failed');
    }
    
    const data = await response.json();
    
    const address = data.address || {};
    const barangay = address.village || 
                    address.suburb || 
                    address.neighbourhood || 
                    address.hamlet || 
                    address.city_district ||
                    address.municipality ||
                    'Unknown Location';
    
    return barangay;
  } catch (error) {
    console.error('Reverse geocoding error:', error);
    return 'Location unavailable';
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

      // First pass: process basic data without geocoding
      const basicScans: ScanData[] = snapshot.docs.map((docSnapshot) => {
        const data = docSnapshot.data();
        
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

        const diseaseName = data.diseaseName || 'Unknown';
        const locationName = data.barangay || 'Unknown';
        
        return {
          diseaseName: diseaseName,
          severity: (data.severity || 'unknown').toLowerCase(),
          status: (data.status || 'pending').toLowerCase(),
          barangay: locationName,
          dateScanned: dateScannedValue,
          latitude: data.latitude || null,
          longitude: data.longitude || null,
        };
      });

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
    const headers = ['Date Scanned', 'Disease Name', 'Severity', 'Status', 'Barangay', 'Latitude', 'Longitude'];
    const csvData = filteredScans.map(scan => [
      new Date(scan.dateScanned).toLocaleString(),
      scan.diseaseName,
      scan.severity,
      scan.status,
      scan.barangay || 'N/A',
      scan.latitude?.toFixed(6) || 'N/A',
      scan.longitude?.toFixed(6) || 'N/A'
    ]);
    
    const csvContent = [
      headers.join(','),
      ...csvData.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `Rice_Disease_Report_${new Date().toISOString().split('T')[0]}.csv`);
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
      let yOffset = 20;

      // Title
      pdf.setFontSize(20);
      pdf.setTextColor(40, 40, 40);
      pdf.text('Rice Disease Analytics Report', pageWidth / 2, yOffset, { align: 'center' });
      yOffset += 10;

      // Date range if filtered
      pdf.setFontSize(10);
      pdf.setTextColor(100, 100, 100);
      const currentDate = new Date().toLocaleDateString();
      const currentTime = new Date().toLocaleTimeString();
      pdf.text(`Generated: ${currentDate} ${currentTime}`, pageWidth / 2, yOffset, { align: 'center' });
      yOffset += 5;
      
      if (filters.startDate || filters.endDate) {
        const dateText = `Date Range: ${filters.startDate || 'Start'} to ${filters.endDate || 'End'}`;
        pdf.text(dateText, pageWidth / 2, yOffset, { align: 'center' });
        yOffset += 10;
      } else {
        yOffset += 5;
      }

      // Summary stats (exclude Healthy)
      pdf.setFontSize(10);
      const totalDiseasedScans = filteredScans.filter(s => s.diseaseName !== 'Healthy').length;
      const uniqueDiseasesNonHealthy = Array.from(new Set(
        filteredScans.filter(s => s.diseaseName && s.diseaseName !== 'Healthy').map(s => s.diseaseName as string)
      )).length;
      pdf.text(`Total Diseased Scans: ${totalDiseasedScans}`, 15, yOffset);
      yOffset += 6;
      pdf.text(`Total Disease Types: ${uniqueDiseasesNonHealthy}`, 15, yOffset);
      yOffset += 6;
      
      const caseStatusData = getCaseStatusData();
      pdf.text(`Pending Cases: ${caseStatusData.find(d => d.label === 'Pending')?.value || 0}`, 15, yOffset);
      yOffset += 6;
      pdf.text(`Treated Cases: ${caseStatusData.find(d => d.label === 'Treated')?.value || 0}`, 15, yOffset);
      yOffset += 15;

      // Function to add chart to PDF
      const addChartToPDF = (canvas: HTMLCanvasElement | null, title: string) => {
        if (!canvas) {
          console.warn(`Canvas for ${title} not found`);
          return;
        }
        
        try {
          const imgData = canvas.toDataURL('image/png', 1.0);
          const imgWidth = pageWidth - 30;
          const imgHeight = (canvas.height * imgWidth) / canvas.width;
          
          // Check if we need a new page
          if (yOffset + imgHeight + 20 > pageHeight) {
            pdf.addPage();
            yOffset = 20;
          }
          
          pdf.setFontSize(12);
          pdf.setTextColor(40, 40, 40);
          pdf.text(title, 15, yOffset);
          yOffset += 10;
          
          pdf.addImage(imgData, 'PNG', 15, yOffset, imgWidth, imgHeight);
          yOffset += imgHeight + 15;
        } catch (error) {
          console.error(`Error adding chart ${title}:`, error);
        }
      };

      // Add all charts
      console.log('Adding charts to PDF...');
      addChartToPDF(barChartRef.current, 'Monthly Disease Distribution');
      
      // Add pie chart with smaller size
      if (pieChartRef.current) {
        try {
          const imgData = pieChartRef.current.toDataURL('image/png', 1.0);
          const imgWidth = 80; // Smaller width for pie chart
          const imgHeight = (pieChartRef.current.height * imgWidth) / pieChartRef.current.width;
          
          // Check if we need a new page
          if (yOffset + imgHeight + 20 > pageHeight) {
            pdf.addPage();
            yOffset = 20;
          }
          
          pdf.setFontSize(12);
          pdf.setTextColor(40, 40, 40);
          pdf.text('Case Status Breakdown', 15, yOffset);
          yOffset += 10;
          
          // Center the smaller pie chart
          const xOffset = (pageWidth - imgWidth) / 2;
          pdf.addImage(imgData, 'PNG', xOffset, yOffset, imgWidth, imgHeight);
          yOffset += imgHeight + 10;
          
          // Add case status table below the pie chart
          const statusTableData = caseStatusData.map(status => [
            status.label,
            status.value.toString(),
            `${Math.round((status.value / (caseStatusData.reduce((sum, item) => sum + item.value, 0) || 1)) * 100)}%`
          ]);
          
          autoTable(pdf, {
            head: [['Status', 'Count', 'Percentage']],
            body: statusTableData,
            startY: yOffset,
            theme: 'grid',
            headStyles: {
              fillColor: [34, 197, 94],
              textColor: 255,
              fontStyle: 'bold',
            },
            styles: {
              fontSize: 10,
              cellPadding: 3,
              halign: 'center',
            },
            alternateRowStyles: {
              fillColor: [245, 245, 245],
            },
            margin: { left: (pageWidth - 120) / 2, right: (pageWidth - 120) / 2 },
          });
          
          yOffset = (pdf as any).lastAutoTable.finalY + 15;
        } catch (error) {
          console.error('Error adding pie chart:', error);
        }
      }
      
      addChartToPDF(lineChartRef.current, 'Disease Trends Over Time');
      addChartToPDF(radarChartRef.current, 'System Performance Metrics');
      addChartToPDF(areaChartRef.current, 'Total Scanned Diseases');

      // Add summary data tables
      pdf.addPage();
      yOffset = 20;
      
      // Disease Distribution Table
      pdf.setFontSize(14);
      pdf.setTextColor(40, 40, 40);
      pdf.text('Disease Distribution Summary', 15, yOffset);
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
        },
        styles: {
          fontSize: 10,
          cellPadding: 3,
        },
        alternateRowStyles: {
          fillColor: [245, 245, 245],
        },
      });
      
      yOffset = (pdf as any).lastAutoTable.finalY + 15;
      
      // High-Risk Areas Table
      if (yOffset > pageHeight - 60) {
        pdf.addPage();
        yOffset = 20;
      }
      
      pdf.setFontSize(14);
      pdf.text('High-Risk Areas (GPS-based)', 15, yOffset);
      yOffset += 10;
      
      const barangayData = getBarangayData();
      const barangayTableData = barangayData.slice(0, 10).map((barangay, index) => {
        const totalInfected = filteredScans.filter(s => s.diseaseName !== 'Healthy').length;
        const count = Math.round((barangay.percentage / 100) * totalInfected);
        return [(index + 1).toString(), barangay.name, `${barangay.percentage}%`, count.toString()];
      });
      
      autoTable(pdf, {
        head: [['Rank', 'Barangay', 'Percentage', 'Cases']],
        body: barangayTableData,
        startY: yOffset,
        theme: 'grid',
        headStyles: {
          fillColor: [239, 68, 68],
          textColor: 255,
          fontStyle: 'bold',
        },
        styles: {
          fontSize: 10,
          cellPadding: 3,
        },
        alternateRowStyles: {
          fillColor: [245, 245, 245],
        },
      });
      
      yOffset = (pdf as any).lastAutoTable.finalY + 15;

      // Add footer to all pages
      const pageCount = pdf.getNumberOfPages();
      for (let i = 1; i <= pageCount; i++) {
        pdf.setPage(i);
        pdf.setFontSize(8);
        pdf.setTextColor(150);
        pdf.text(
          `Page ${i} of ${pageCount}`,
          pageWidth / 2,
          pageHeight - 10,
          { align: 'center' }
        );
      }

      pdf.save(`Rice_Disease_Analytics_Report_${new Date().toISOString().split('T')[0]}.pdf`);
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
    
    let csvContent = 'Rice Disease Summary Report\n';
    csvContent += `Generated: ${new Date().toLocaleString()}\n\n`;
    
    csvContent += 'Disease Distribution\n';
    csvContent += 'Disease Name,Percentage,Count\n';
    diseaseData.forEach(d => {
      const count = Math.round((d.percentage / 100) * totalDiseased);
      csvContent += `"${d.name}",${d.percentage}%,${count}\n`;
    });
    
    csvContent += '\nCase Status Breakdown\n';
    csvContent += 'Status,Count\n';
    caseStatusData.forEach(d => {
      csvContent += `"${d.label}",${d.value}\n`;
    });
    
    csvContent += '\nHigh-Risk Areas\n';
    csvContent += 'Barangay,Percentage\n';
    barangayData.forEach(d => {
      csvContent += `"${d.name}",${d.percentage}%\n`;
    });
    
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    const url = URL.createObjectURL(blob);
    link.setAttribute('href', url);
    link.setAttribute('download', `Rice_Disease_Summary_${new Date().toISOString().split('T')[0]}.csv`);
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
      if (scan.barangay && 
          scan.diseaseName !== 'Healthy' &&
          scan.barangay !== 'Unknown' &&
          scan.barangay !== 'Unknown Location' &&
          scan.barangay !== 'Location unavailable') {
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

  // Calculate monthly disease distribution from filtered scans
  const getMonthlyData = () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const diseases = ['Bacterial Leaf Blight', 'Brown Spot', 'Tungro', 'Sheath Blight', 'Rice Blast'];
    
    const monthlyData: { [disease: string]: number[] } = {};
    diseases.forEach(disease => {
      monthlyData[disease] = new Array(12).fill(0);
    });

    filteredScans.forEach(scan => {
      if (scan.diseaseName !== 'Healthy') {
        const date = new Date(scan.dateScanned);
        const month = date.getMonth();
        
        if (monthlyData[scan.diseaseName]) {
          monthlyData[scan.diseaseName][month]++;
        }
      }
    });

    return {
      labels: months,
      datasets: diseases.map(disease => ({
        label: disease,
        data: monthlyData[disease],
        backgroundColor: diseaseColors[disease],
      }))
    };
  };

  // Calculate line chart data from filtered scans
  const getLineChartData = () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const diseases = ['Bacterial Leaf Blight', 'Brown Spot', 'Tungro', 'Sheath Blight', 'Rice Blast'];
    
    const monthlyData: { [disease: string]: number[] } = {};
    diseases.forEach(disease => {
      monthlyData[disease] = new Array(12).fill(0);
    });

    filteredScans.forEach(scan => {
      if (scan.diseaseName !== 'Healthy') {
        const date = new Date(scan.dateScanned);
        const month = date.getMonth();
        
        if (monthlyData[scan.diseaseName]) {
          monthlyData[scan.diseaseName][month]++;
        }
      }
    });

    return {
      labels: months,
      datasets: diseases.map(disease => ({
        label: disease,
        data: monthlyData[disease],
        borderColor: diseaseColors[disease],
        backgroundColor: diseaseColors[disease] + '1A',
        tension: 0.4,
        borderWidth: 2.5,
        pointRadius: 0,
        pointHoverRadius: 6,
        pointHoverBackgroundColor: diseaseColors[disease],
        pointHoverBorderColor: '#fff',
        pointHoverBorderWidth: 2,
      }))
    };
  };

  // Calculate area chart data from filtered scans
  const getAreaChartData = () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const monthlyCounts = new Array(12).fill(0);

    filteredScans.forEach(scan => {
      if (scan.diseaseName !== 'Healthy') {
        const date = new Date(scan.dateScanned);
        const month = date.getMonth();
        monthlyCounts[month]++;
      }
    });

    return {
      labels: months,
      datasets: [{
        label: 'Total Scanned Diseases',
        data: monthlyCounts,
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
      s.latitude && s.longitude && s.barangay && s.barangay !== 'Unknown'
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
  const monthlyData = getMonthlyData();
  const lineChartData = getLineChartData();
  const areaChartData = getAreaChartData();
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
                stacked: true,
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
                stacked: true,
                beginAtZero: true,
                grid: {
                  color: 'rgba(0, 0, 0, 0.05)',
                },
                ticks: {
                  font: {
                    size: 11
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
  }, [loading, filteredScans]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <TrendingUp className="w-5 h-5 sm:w-6 sm:h-6 text-white animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Reports and Analytics</h1>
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
            <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Reports and Analytics</h1>
            <p className="text-sm sm:text-base text-gray-600">Comprehensive analytics dashboard for rice disease monitoring</p>
          </div>
        </div>
        <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
      </div>

      {/* Filter and Export Controls */}
      <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 flex flex-row flex-wrap items-center justify-between gap-3">
        {/* Advanced Filter Button */}
        <button
          onClick={() => setShowFilterPanel(!showFilterPanel)}
          className={`flex items-center gap-2 px-5 py-2 rounded-xl font-medium text-sm transition-all duration-200 ${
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
            className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white px-6 py-2 rounded-xl text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200"
          >
            <Download className="w-4 h-4" />
            Export
          </button>

          {/* Download Menu Dropdown */}
          {showDownloadMenu && (
            <div className="absolute right-0 mt-2 w-56 bg-white rounded-lg shadow-xl border border-gray-200 z-50">
              <div className="py-2">
                <button
                  onClick={downloadCSV}
                  className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                >
                  <FileDown className="w-4 h-4 text-green-600" />
                  <div>
                    <div className="font-medium">Export Data as CSV</div>
                    <div className="text-xs text-gray-500">Download all scan records</div>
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
                
                <button
                  onClick={downloadPDF}
                  className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-100 flex items-center gap-3"
                >
                  <FileDown className="w-4 h-4 text-red-600" />
                  <div>
                    <div className="font-medium">Export Charts as PDF</div>
                    <div className="text-xs text-gray-500">Download all visualizations</div>
                  </div>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Collapsible Advanced Filter Panel */}
      {showFilterPanel && (
        <div className="bg-white rounded-xl shadow-lg border border-gray-200 p-4 sm:p-6 animate-in slide-in-from-top duration-300">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-lg font-semibold text-gray-800 flex items-center gap-2">
              <Filter className="w-5 h-5" />
              Advanced Filters
            </h3>
            <div className="flex items-center gap-2">
              {hasActiveFilters() && (
                <button
                  onClick={clearAllFilters}
                  className="text-sm text-red-600 hover:text-red-700 font-medium px-3 py-1 rounded-lg hover:bg-red-50 transition-colors"
                >
                  Clear All
                </button>
              )}
              <button
                onClick={() => setShowFilterPanel(false)}
                className="text-gray-400 hover:text-gray-600 p-1 rounded-lg hover:bg-gray-100 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Date Range Filter */}
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-semibold text-gray-700">
                <Calendar className="w-4 h-4" />
                Date Range
              </label>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-600 mb-1 block">Start Date</label>
                  <input
                    type="date"
                    value={filters.startDate}
                    onChange={(e) => setFilters(prev => ({ ...prev, startDate: e.target.value }))}
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-600 mb-1 block">End Date</label>
                  <input
                    type="date"
                    value={filters.endDate}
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
              <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                {uniqueBarangays.slice(0, 15).map(barangay => (
                  <button
                    key={barangay}
                    onClick={() => toggleFilter('selectedBarangays', barangay)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                      filters.selectedBarangays.includes(barangay)
                        ? 'bg-purple-600 text-white shadow-md'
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
          <h3 className="text-sm sm:text-base font-semibold text-gray-700 mb-4">Monthly Disease Distribution</h3>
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
        <h3 className="text-sm sm:text-base font-semibold text-gray-700 mb-4">Disease Trends Over Time</h3>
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
          <h3 className="text-sm sm:text-base font-semibold text-gray-700 mb-4">Total Scanned Diseases</h3>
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
            <h3 className="text-sm sm:text-base font-semibold text-gray-800">High-Risk Areas (GPS-based)</h3>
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
