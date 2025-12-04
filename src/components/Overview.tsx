import React, { useState, useEffect, useRef } from "react";
import { Activity, CheckCircle, UserCog, Users } from "lucide-react";
import { collection, getDocs, query, orderBy, limit, Timestamp, collectionGroup, setDoc, doc, getDoc } from "firebase/firestore";
import { db } from "../firebaseauth/myfirebase";
import { Chart as ChartJS, registerables } from 'chart.js';

import { MapContainer, TileLayer, useMap, Polygon } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.heat";
import L from "leaflet";
import { tayabasCityBoundary } from '../data/tayabasCityBoundary';

// Register Chart.js components
ChartJS.register(...registerables);

interface ScanData {
  diseaseName: string;
  severity: string;
  status: string;
  barangay: string | null;
  dateScanned: number;
  latitude: number | null;
  longitude: number | null;
}

interface LocationData {
  lat: number;
  lng: number;
  severity: string;
  barangay: string;
  diseaseType?: string;
}

interface DiseaseLocations {
  brownSpot: LocationData[];
  sheathBlight: LocationData[];
  tungro: LocationData[];
  leafBlast: LocationData[];
  bacterialLeafBlight: LocationData[];
}

const severityColors = {
  mild: '#eab308',
  moderate: '#f97316',
  severe: '#ef4444',
};

// Disease color mapping
const diseaseColors: { [key: string]: string } = {
  'Brown Spot': '#3CB794',
  'Bacterial Leaf Blight': '#2A6F7F',
  'Sheath Blight': '#F7A36B',
  'Tungro': '#F4D35E',
  'Rice Blast': '#F2765D',
};

// In-memory cache for geocoding results
const geocodeCache = new Map<string, string>();

const getCachedLocation = (lat: number, lng: number): string | null => {
  const key = `${lat.toFixed(4)}_${lng.toFixed(4)}`;
  return geocodeCache.get(key) || null;
};

const setCachedLocation = (lat: number, lng: number, location: string) => {
  const key = `${lat.toFixed(4)}_${lng.toFixed(4)}`;
  geocodeCache.set(key, location);
};

// Mapbox API Key
const MAPBOX_ACCESS_TOKEN = 'pk.eyJ1IjoicmljZWN1ZS10YXlhYmFzIiwiYSI6ImNtaWNqaG5nazFqMWwybW9zb3lpd3VhcHgifQ.DCrDX-CodWRnbAIwAdZCSQ';

// Reverse geocoding function with in-memory caching using Mapbox
const reverseGeocode = async (lat: number, lng: number): Promise<string> => {
  const cached = getCachedLocation(lat, lng);
  if (cached) {
    return cached;
  }

  try {
    // No need for delay with Mapbox - better rate limits
    const response = await fetch(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${lng},${lat}.json?access_token=${MAPBOX_ACCESS_TOKEN}&types=locality,place,neighborhood`
    );
    
    if (!response.ok) {
      throw new Error('Geocoding failed');
    }
    
    const data = await response.json();
    
    if (data.features && data.features.length > 0) {
      const feature = data.features[0];
      const barangay = feature.text || feature.place_name || '';
      setCachedLocation(lat, lng, barangay);
      return barangay;
    }
    
    return '';
  } catch (error) {
    console.error('Reverse geocoding error:', error);
    return '';
  }
};

// Forward geocoding function using Mapbox
const forwardGeocode = async (barangay: string): Promise<{ lat: number; lng: number } | null> => {
  try {
    const searchQuery = `${barangay}, Tayabas City, Quezon, Philippines`;
    const response = await fetch(
      `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(searchQuery)}.json?access_token=${MAPBOX_ACCESS_TOKEN}&limit=1`
    );
    
    if (!response.ok) {
      throw new Error('Geocoding failed');
    }
    
    const data = await response.json();
    
    if (data.features && data.features.length > 0) {
      const [lng, lat] = data.features[0].center;
      return { lat, lng };
    }
    
    return null;
  } catch (error) {
    console.error('Forward geocoding error:', error);
    return null;
  }
};

// Real-time Heatmap Layer - Consistent with MapPage visualization
// Shows all disease types with severity-based coloring
const RealTimeHeatmapLayer: React.FC<{ diseaseLocations: DiseaseLocations }> = ({ diseaseLocations }) => {
  const map = useMap();

  useEffect(() => {
    // Remove existing custom layers
    map.eachLayer((layer: any) => {
      if (layer.options?.customLayer) map.removeLayer(layer);
    });

    // Group all locations by severity (across all diseases)
    const severityGroups: { [key: string]: [number, number, number][] } = {
      mild: [],
      moderate: [],
      severe: []
    };
    
    // Combine all disease locations and group by severity
    Object.values(diseaseLocations).forEach(locations => {
      locations.forEach((location: LocationData) => {
        const severity = location.severity;
        if (severityGroups[severity]) {
          severityGroups[severity].push([location.lat, location.lng, 1.0]);
        }
      });
    });

    // Add heatmap layers in order (mild -> moderate -> severe)
    // This ensures proper layering with severe cases on top
    const severityOrder = ['mild', 'moderate', 'severe'];
    severityOrder.forEach(severity => {
      const points = severityGroups[severity];
      if (points.length > 0) {
        const color = severityColors[severity as keyof typeof severityColors];
        const heatLayer = (L as any).heatLayer(points, {
          radius: 50,
          blur: 25,
          maxZoom: 17,
          minOpacity: 0.4,
          max: 1.0,
          gradient: {
            0.0: "transparent",
            0.3: color + "60",
            0.6: color + "B0",
            1.0: color + "F0",
          },
        });
        heatLayer.options.customLayer = true;
        heatLayer.addTo(map);
      }
    });
  }, [map, diseaseLocations]);

  return null;
};

const Overview: React.FC = () => {
  const [activeAdmins, setActiveAdmins] = useState(0);
  const [activeFarmers, setActiveFarmers] = useState(0);
  const [loading, setLoading] = useState(true);
  const [scansData, setScansData] = useState<ScanData[]>([]);
  const [mapLocations, setMapLocations] = useState<LocationData[]>([]);
  const [diseaseLocations, setDiseaseLocations] = useState<DiseaseLocations>({
    brownSpot: [],
    sheathBlight: [],
    tungro: [],
    leafBlast: [],
    bacterialLeafBlight: [],
  });
  const [latestAnnouncement, setLatestAnnouncement] = useState<{
    title: string;
    content: string;
    imageUrl?: string;
    publishedDate?: string;
  } | null>(null);
  const [announcementLoading, setAnnouncementLoading] = useState(true);
  
  const barChartRef = useRef<HTMLCanvasElement>(null);
  const pieChartRef = useRef<HTMLCanvasElement>(null);
  const barChartInstance = useRef<ChartJS | null>(null);
  const pieChartInstance = useRef<ChartJS | null>(null);

  const formatDate = (timestamp: Timestamp | undefined) => {
    if (!timestamp) return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const date = timestamp.toDate();
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  };

  // Fetch scans data - process all locations with GPS coordinates
  useEffect(() => {
    const fetchScans = async () => {
      try {
        console.log('Fetching scans from Firestore...');
        
        const scansQuery = query(collectionGroup(db, 'scans'));
        const snapshot = await getDocs(scansQuery);
        
        console.log('Total documents found:', snapshot.size);
        
        if (snapshot.empty) {
          console.warn('No scan documents found');
          return;
        }

        // Cache for user barangays
        const userBarangayCache: { [userId: string]: string } = {};

        // Process cases and geocode locations with GPS coordinates
        const scans: ScanData[] = [];
        const locations: DiseaseLocations = {
          brownSpot: [],
          sheathBlight: [],
          tungro: [],
          leafBlast: [],
          bacterialLeafBlight: [],
        };
        
        const geocodePromises: Promise<void>[] = [];
        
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
          
          // Get real barangay from coordinates if available, or use scan/user barangay
          let locationName = data.barangay || (userId ? userBarangayCache[userId] : null);
          
          if (data.latitude && data.longitude) {
            const cachedLocation = getCachedLocation(data.latitude, data.longitude);
            if (cachedLocation) {
              locationName = cachedLocation;
            } else {
              try {
                const geocodedLocation = await reverseGeocode(data.latitude, data.longitude);
                if (geocodedLocation) {
                  locationName = geocodedLocation;
                  await setDoc(docSnapshot.ref, { barangay: locationName }, { merge: true });
                }
              } catch (error) {
                console.error('Reverse geocoding failed for scan:', docSnapshot.id, error);
              }
            }
          }
          
          // Include ALL scans with a valid barangay (for charts and stats)
          if (locationName) {
            scans.push({
              diseaseName: diseaseName,
              severity: (data.severity || 'unknown').toLowerCase(),
              status: (data.status || 'pending').toLowerCase(),
              barangay: locationName,
              dateScanned: dateScannedValue,
              latitude: data.latitude || null,
              longitude: data.longitude || null,
            });
          }
          
          // For MAP ONLY: categorize by disease type
          if (locationName) {
            const diseaseNameNormalized = diseaseName.toLowerCase().replace(/\s+/g, '');
            const severity = (data.severity || 'unknown').toLowerCase();
            
            let diseaseKey: keyof DiseaseLocations | null = null;
            if (diseaseNameNormalized.includes('brownspot')) diseaseKey = 'brownSpot';
            else if (diseaseNameNormalized.includes('sheathblight')) diseaseKey = 'sheathBlight';
            else if (diseaseNameNormalized.includes('tungro')) diseaseKey = 'tungro';
            else if (diseaseNameNormalized.includes('leafblast') || diseaseNameNormalized.includes('riceblast')) diseaseKey = 'leafBlast';
            else if (diseaseNameNormalized.includes('bacterialleafblight')) diseaseKey = 'bacterialLeafBlight';
            
            if (diseaseKey) {
              // If coordinates exist, use them directly
              if (data.latitude && data.longitude) {
                locations[diseaseKey].push({
                  lat: data.latitude,
                  lng: data.longitude,
                  severity: severity,
                  barangay: locationName,
                  diseaseType: diseaseKey,
                });
              }
              // If no coordinates but barangay exists, geocode it
              else {
                const promise = forwardGeocode(locationName).then(coords => {
                  if (coords) {
                    locations[diseaseKey!].push({
                      lat: coords.lat,
                      lng: coords.lng,
                      severity: severity,
                      barangay: locationName,
                      diseaseType: diseaseKey!,
                    });
                    console.log(`Geocoded ${locationName} to`, coords);
                  } else {
                    console.warn(`Could not geocode barangay: ${locationName}`);
                  }
                });
                geocodePromises.push(promise);
              }
            }
          }
        }
        
        // Wait for all geocoding to complete
        await Promise.all(geocodePromises);

        // Combine all disease locations into a single array for the map
        const allLocations: LocationData[] = [
          ...locations.brownSpot,
          ...locations.sheathBlight,
          ...locations.tungro,
          ...locations.leafBlast,
          ...locations.bacterialLeafBlight,
        ];

        setScansData(scans);
        setMapLocations(allLocations);
        setDiseaseLocations(locations);
        console.log('Processed scans:', scans.length);
        console.log('Map locations by disease:', {
          brownSpot: locations.brownSpot.length,
          sheathBlight: locations.sheathBlight.length,
          tungro: locations.tungro.length,
          leafBlast: locations.leafBlast.length,
          bacterialLeafBlight: locations.bacterialLeafBlight.length,
          total: allLocations.length
        });

      } catch (error) {
        console.error('Error fetching scans:', error);
      }
    };

    fetchScans();
  }, []);

  // Calculate case status data
  const getCaseStatusData = () => {
    const pending = scansData.filter(s => s.status === 'pending').length;
    const treated = scansData.filter(s => s.status === 'treated').length;
    const archived = scansData.filter(s => s.status === 'archived' || s.status === 'archive').length;

    return [
      { label: 'Pending', value: pending, color: '#F7A36B' },
      { label: 'Treated', value: treated, color: '#A8D386' },
      { label: 'Archived', value: archived, color: '#6B7280' },
    ];
  };

  // Calculate disease distribution data
  const getDiseaseData = () => {
    const diseases = ['Bacterial Leaf Blight', 'Brown Spot', 'Tungro', 'Sheath Blight', 'Rice Blast'];
    const diseaseCounts: { [key: string]: number } = {};

    diseases.forEach(d => { diseaseCounts[d] = 0; });

    scansData.forEach(scan => {
      if (scan.diseaseName && diseases.includes(scan.diseaseName)) {
        diseaseCounts[scan.diseaseName] = (diseaseCounts[scan.diseaseName] || 0) + 1;
      }
    });

    const total = Object.values(diseaseCounts).reduce((sum, n) => sum + n, 0) || 1;

    return diseases
      .map(name => {
        const count = diseaseCounts[name] || 0;
        return {
          name,
          percentage: Math.round((count / total) * 100),
          color: diseaseColors[name] || '#6B7280'
        };
      })
      .sort((a, b) => b.percentage - a.percentage)
      .slice(0, 3);
  };

  // Calculate barangay infection data - GPS-based with overall percentage (same as Reports.tsx)
  const getBarangayData = () => {
    const barangayCounts: { [key: string]: number } = {};
    
    scansData.forEach(scan => {
      if (scan.barangay && scan.diseaseName !== 'Healthy') {
        barangayCounts[scan.barangay] = (barangayCounts[scan.barangay] || 0) + 1;
      }
    });

    const totalInConsideration = Object.values(barangayCounts).reduce((sum, n) => sum + n, 0) || 1;

    return Object.entries(barangayCounts)
      .map(([name, count]) => ({
        name,
        percentage: Math.round((count / totalInConsideration) * 100)
      }))
      .sort((a, b) => b.percentage - a.percentage)
      .slice(0, 3);
  };

  // Calculate monthly disease distribution
  const getMonthlyData = () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const diseases = ['Bacterial Leaf Blight', 'Brown Spot', 'Tungro', 'Sheath Blight', 'Rice Blast'];
    
    const monthlyData: { [disease: string]: number[] } = {};
    diseases.forEach(disease => {
      monthlyData[disease] = new Array(12).fill(0);
    });

    scansData.forEach(scan => {
      const date = new Date(scan.dateScanned);
      const month = date.getMonth();
      
      if (monthlyData[scan.diseaseName]) {
        monthlyData[scan.diseaseName][month]++;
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

  // Calculate map stats from disease locations
  const getMapStats = () => {
    const stats = { mild: 0, moderate: 0, severe: 0, total: 0 };
    
    // Count across all disease types
    Object.values(diseaseLocations).forEach(locations => {
      locations.forEach((location: LocationData) => {
        if (stats[location.severity as keyof typeof stats] !== undefined) {
          stats[location.severity as keyof typeof stats]++;
          stats.total++;
        }
      });
    });
    
    return stats;
  };

  // Calculate active and resolved cases
  const getActiveCases = () => {
    return scansData.filter(s => s.status === 'pending' || s.status === 'active').length;
  };

  const getTreatedCases = () => {
    return scansData.filter(s => s.status === 'treated').length;
  };

  const caseStatusData = getCaseStatusData();
  const diseaseData = getDiseaseData();
  const barangayData = getBarangayData();
  const monthlyData = getMonthlyData();
  const mapStats = getMapStats();
  const activeCases = getActiveCases();
  const treatedCases = getTreatedCases();

  // Fetch latest announcement
  useEffect(() => {
    const fetchLatestAnnouncement = async () => {
      try {
        setAnnouncementLoading(true);
        const announcementsRef = collection(db, 'announcements');
        const q = query(announcementsRef, orderBy('createdAt', 'desc'), limit(1));
        const querySnapshot = await getDocs(q);
        
        if (!querySnapshot.empty) {
          const doc = querySnapshot.docs[0];
          const data = doc.data();
          setLatestAnnouncement({
            title: data.title || 'Announcement',
            content: data.content || 'No content available.',
            imageUrl: data.imageUrl || '/cao.png',
            publishedDate: data.publishedDate || formatDate(data.createdAt)
          });
        } else {
          setLatestAnnouncement({
            title: 'No Announcements',
            content: 'There are currently no announcements available. Check back later for updates!',
            imageUrl: '/cao.png',
            publishedDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
          });
        }
      } catch (error) {
        console.error('Error fetching latest announcement:' , error);
        setLatestAnnouncement({
          title: 'Error Loading Announcement',
          content: 'Unable to load announcements at this time. Please try again later.',
          imageUrl: '/cao.png',
          publishedDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
        });
      } finally {
        setAnnouncementLoading(false);
      }
    };

    fetchLatestAnnouncement();
  }, []);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const adminSnapshot = await getDocs(collection(db, "admins"));
        const admins = adminSnapshot.docs.map((doc) => doc.data());
        setActiveAdmins(
          admins.filter((a) => {
            const status = (a.accountStatus || a.status || '').toString().trim().toLowerCase();
            return status === 'active';
          }).length
        );

        const farmerSnapshot = await getDocs(collection(db, "users"));
        const farmers = farmerSnapshot.docs.map((doc) => doc.data());
        setActiveFarmers(farmers.filter((f) => {
          const status = (f.status || '').toString().trim().toLowerCase();
          return status === 'approved' || status === 'active';
        }).length);
      } catch (err) {
        console.error("Error fetching stats:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
  }, []);

  useEffect(() => {
    if (scansData.length === 0) return;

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

    return () => {
      if (barChartInstance.current) barChartInstance.current.destroy();
      if (pieChartInstance.current) pieChartInstance.current.destroy();
    };
  }, [scansData, monthlyData, caseStatusData]);

  return (
    <div className="space-y-6 w-full">
      {/* Announcement Section */}
      <div className="flex flex-col md:flex-row bg-[#e1efd8] border-2 border-[#136232] rounded-2xl shadow p-4 gap-4 sm:gap-6">
        <div className="flex-shrink-0 flex justify-center">
          {announcementLoading ? (
            <div className="w-[220px] h-[184px] md:w-[282px] md:h-[236px] bg-gray-300 animate-pulse rounded-xl border border-[#136232]"></div>
          ) : (
            <img
              src={latestAnnouncement?.imageUrl || '/announce_cao.png'}
              alt="Announcement"
              className="w-[220px] h-[184px] md:w-[282px] md:h-[236px] object-cover rounded-xl border border-[#136232]"
              onError={(e) => {
                e.currentTarget.src = '/announce_cao.png';
              }}
            />
          )}
        </div>
        <div className="flex-1 flex flex-col justify-start md:justify-center text-center md:text-left">
          {announcementLoading ? (
            <div className="space-y-3">
              <div className="h-6 bg-gray-300 rounded animate-pulse w-3/4 mx-auto md:mx-0"></div>
              <div className="h-4 bg-gray-300 rounded animate-pulse"></div>
              <div className="h-4 bg-gray-300 rounded animate-pulse w-5/6"></div>
              <div className="h-4 bg-gray-300 rounded animate-pulse w-4/5"></div>
            </div>
          ) : (
            <>
              <div className="flex items-center justify-center md:justify-start gap-2 mb-2">
                <h3 className="text-sm sm:text-base md:text-lg font-bold text-[#136232]">
                  {latestAnnouncement?.title || '📢 Announcement'}
                </h3>
              </div>
              
              {latestAnnouncement && latestAnnouncement.title && latestAnnouncement.title.length <= 50 && (
                <p className="text-xs sm:text-sm md:text-base text-gray-800 leading-relaxed line-clamp-5">
                  {latestAnnouncement?.content || 'No announcements available at this time.'}
                </p>
              )}
              
              {latestAnnouncement?.publishedDate && (
                <p className="text-xs text-gray-600 mt-2 italic">
                  Published: {latestAnnouncement.publishedDate}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-col">
          <div className="flex items-center gap-2 mb-2">
            <Users className="w-5 h-5 text-green-500" />
            <span className="text-sm text-gray-600">Active Farmers</span>
          </div>
          <div className="text-2xl font-bold text-green-600">
            {loading ? "..." : activeFarmers.toString()}
          </div>
        </div>

        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-col">
          <div className="flex items-center gap-2 mb-2">
            <UserCog className="w-5 h-5 text-blue-500" />
            <span className="text-sm text-gray-600">Active Admins</span>
          </div>
          <div className="text-2xl font-bold text-blue-600">
            {loading ? "..." : activeAdmins.toString()}
          </div>
        </div>

        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-col">
          <div className="flex items-center gap-2 mb-2">
            <Activity className="w-5 h-5 text-orange-500" />
            <span className="text-sm text-gray-600">Pending Cases</span>
          </div>
          <div className="text-2xl font-bold text-orange-600">{activeCases}</div>
        </div>

        <div className="bg-white rounded-xl p-4 shadow-sm border border-gray-100 flex flex-col">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle className="w-5 h-5 text-green-500" />
            <span className="text-sm text-gray-600">Treated Cases</span>
          </div>
          <div className="text-2xl font-bold text-green-600">{treatedCases}</div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6">
        <div className="bg-white rounded-2xl shadow p-4 sm:p-6">
          <h3 className="text-sm sm:text-base font-semibold text-gray-800 mb-4">
            Monthly Disease Distribution
          </h3>
          <div className="h-72 sm:h-80 lg:h-96">
            {scansData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-500">
                <p>No data available</p>
              </div>
            ) : (
              <canvas ref={barChartRef}></canvas>
            )}
          </div>
        </div>

        <div className="bg-white rounded-2xl shadow p-4 sm:p-6">
          <h3 className="text-sm sm:text-base font-semibold text-gray-800 mb-4">
            Case Status Breakdown
          </h3>
          <div className="h-72 sm:h-80 lg:h-96 flex flex-col lg:flex-row gap-4 items-center justify-center">
            {scansData.length === 0 ? (
              <div className="flex items-center justify-center h-full text-gray-500">
                <p>No data available</p>
              </div>
            ) : (
              <>
                <div className="relative w-full lg:flex-1 max-w-[240px] sm:max-w-[280px] lg:max-w-sm h-40 sm:h-48 lg:h-full flex items-center justify-center">
                  <canvas ref={pieChartRef}></canvas>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-lg sm:text-xl lg:text-2xl font-bold text-gray-800">
                      {caseStatusData.reduce((sum, item) => sum + item.value, 0)}
                    </span>
                    <span className="text-[10px] sm:text-xs lg:text-sm text-gray-500">Total Cases</span>
                  </div>
                </div>
                <div className="grid grid-cols-2 lg:flex lg:flex-col gap-x-4 sm:gap-x-6 gap-y-2 lg:gap-2 justify-center w-full lg:w-auto px-4 lg:px-0">
                  {caseStatusData.map((item, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <div className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }}></div>
                      <span className="text-[10px] sm:text-xs lg:text-sm text-gray-700 whitespace-nowrap">{item.label}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Diseases & Barangays */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 sm:gap-6">
        <div className="bg-white rounded-2xl shadow p-4 sm:p-6">
          <h3 className="text-sm sm:text-base font-semibold text-gray-800 mb-3 sm:mb-4">
            Common Rice Leaf Diseases
          </h3>
          <div className="space-y-2 sm:space-y-3">
            {diseaseData.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">No disease data available</p>
            ) : (
              diseaseData.map((disease, i) => (
                <div key={i} className="flex items-center gap-3 sm:gap-4 p-2.5 sm:p-3 bg-gray-50 rounded-xl">
                  <div
                    className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ backgroundColor: disease.color + "20" }}
                  >
                    <div className="w-3 h-3 sm:w-4 sm:h-4 rounded-full" style={{ backgroundColor: disease.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-gray-700 mb-1 truncate">{disease.name}</p>
                    <div className="w-full bg-gray-200 rounded-full h-1.5 sm:h-2">
                      <div
                        className="h-1.5 sm:h-2 rounded-full"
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
          <h3 className="text-sm sm:text-base font-semibold text-gray-800 mb-3 sm:mb-4">High-Risk Areas</h3>
          <div className="space-y-2 sm:space-y-3">
            {barangayData.length === 0 ? (
              <p className="text-sm text-gray-500 text-center py-4">No barangay data available</p>
            ) : (
              barangayData.map((item, i) => (
                <div key={i} className="flex items-center gap-3 sm:gap-4 p-2.5 sm:p-3 bg-gray-50 rounded-xl">
                  <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center bg-red-100 flex-shrink-0">
                    <div className="w-3 h-3 sm:w-4 sm:h-4 rounded-full bg-red-500" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-gray-700 mb-1">{item.name}</p>
                    <div className="w-full bg-gray-200 rounded-full h-1.5 sm:h-2">
                      <div className="h-1.5 sm:h-2 rounded-full bg-red-500" style={{ width: `${item.percentage}%` }} />
                    </div>
                  </div>
                  <span className="text-xs sm:text-sm font-bold text-red-600 flex-shrink-0">{item.percentage}%</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Real-time Map Preview */}
      <div className="bg-white rounded-2xl shadow-lg p-4 sm:p-6 w-full relative z-0">
        <div className="flex items-center justify-between mb-3 sm:mb-4">
          <h3 className="text-sm sm:text-base font-semibold text-gray-800">
            Geographic Disease Distribution
          </h3>
        </div>

        {/* Map Stats */}
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3 mb-3 sm:mb-4">
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-2 sm:p-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 mb-0.5 sm:mb-1">
              <div className="w-1.5 h-1.5 sm:w-2 sm:h-2 bg-yellow-500 rounded-full"></div>
              <span className="text-[10px] sm:text-xs font-medium text-yellow-800">Mild</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-yellow-600">{mapStats.mild}</div>
            <div className="text-[10px] sm:text-xs text-gray-500">
              {mapStats.total > 0 ? Math.round((mapStats.mild / mapStats.total) * 100) : 0}%
            </div>
          </div>
          <div className="bg-orange-50 border border-orange-200 rounded-lg p-2 sm:p-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 mb-0.5 sm:mb-1">
              <div className="w-1.5 h-1.5 sm:w-2 sm:h-2 bg-orange-500 rounded-full"></div>
              <span className="text-[10px] sm:text-xs font-medium text-orange-800">Moderate</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-orange-600">{mapStats.moderate}</div>
            <div className="text-[10px] sm:text-xs text-gray-500">
              {mapStats.total > 0 ? Math.round((mapStats.moderate / mapStats.total) * 100) : 0}%
            </div>
          </div>
          <div className="bg-red-50 border border-red-200 rounded-lg p-2 sm:p-3">
            <div className="flex items-center space-x-1.5 sm:space-x-2 mb-0.5 sm:mb-1">
              <div className="w-1.5 h-1.5 sm:w-2 sm:h-2 bg-red-500 rounded-full"></div>
              <span className="text-[10px] sm:text-xs font-medium text-red-800">Severe</span>
            </div>
            <div className="text-base sm:text-lg font-bold text-red-600">{mapStats.severe}</div>
            <div className="text-[10px] sm:text-xs text-gray-500">
              {mapStats.total > 0 ? Math.round((mapStats.severe / mapStats.total) * 100) : 0}%
            </div>
          </div>
        </div>

        <div className="w-full h-[350px] sm:h-[400px] md:h-[500px] rounded-xl overflow-hidden border-2 border-gray-200">
          {mapLocations.length === 0 ? (
            <div className="flex items-center justify-center h-full bg-gray-100 text-gray-500">
              <p>No location data available</p>
            </div>
          ) : (
            <MapContainer
              center={[14.0268, 121.5920]}
              zoom={12}
              style={{ height: "100%", width: "100%" }}
            >
              <TileLayer
                url={`https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/{z}/{x}/{y}?access_token=${MAPBOX_ACCESS_TOKEN}`}
                attribution='&copy; <a href="https://www.mapbox.com/">Mapbox</a>'
                tileSize={512}
                zoomOffset={-1}
              />
              
              {/* Tayabas City Boundary */}
              <Polygon
                positions={tayabasCityBoundary.geometry.coordinates[0].map(coord => [coord[1], coord[0]])}
                pathOptions={{
                  color: '#22c55e',
                  weight: 3,
                  opacity: 0.8,
                  fillColor: '#22c55e',
                  fillOpacity: 0.05
                }}
              />
              
              <RealTimeHeatmapLayer diseaseLocations={diseaseLocations} />
            </MapContainer>
          )}
        </div>

        {/* Legend */}
        <div className="mt-3 sm:mt-4 p-3 sm:p-4 bg-gray-50 rounded-lg">
          <h4 className="text-xs sm:text-sm font-semibold text-gray-700 mb-2 sm:mb-3">Severity Legend</h4>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-2 sm:gap-3">
            {Object.entries(severityColors).map(([severity, color]) => (
              <div key={severity} className="flex items-center space-x-1.5 sm:space-x-2">
                <div className="w-3 h-3 sm:w-4 sm:h-4 rounded flex-shrink-0" style={{ backgroundColor: color }}></div>
                <span className="text-xs sm:text-sm text-gray-600 capitalize">{severity}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Overview;