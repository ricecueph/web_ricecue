import React, { useEffect, useState } from "react";
import { MapContainer, TileLayer, useMap, Marker, Popup, Polygon } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import "leaflet.heat";
import L from "leaflet";
import { Sliders, MapPin, Zap, Activity, Menu, X } from "lucide-react";
import { Firestore, collectionGroup, getDocs, query, doc, getDoc } from 'firebase/firestore';
import { JSX } from "react/jsx-runtime";
import { tayabasCityBoundary } from '../data/tayabasCityBoundary';

// Fix default markers
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

// Helper function to format farmer name from "LastName, FirstName" to "FirstName LastName"
const formatFarmerName = (name: string) => {
  if (!name) return 'Unknown';
  if (name.includes(',')) {
    const parts = name.split(',').map(part => part.trim());
    return parts.length === 2 ? `${parts[1]} ${parts[0]}` : name;
  }
  return name;
};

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

interface LocationData {
  lat: number;
  lng: number;
  severity: string;
  barangay: string;
  geocodedBarangay?: string;
  damagePercentage?: string;
  status: string;
  dateReported: string;
  dateResolved?: string;
  dateArchived?: string;
  farmerName?: string;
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

const UnifiedSeverityLayer: React.FC<{ 
  diseaseFilters: any; 
  severityFilter: 'all' | 'mild' | 'moderate' | 'severe';
  showOverview: boolean;
  statusFilter: 'all' | 'pending' | 'treated' | 'archived';
  dateFilter: { start: string; end: string };
  diseaseLocations: DiseaseLocations;
}> = ({ diseaseFilters, severityFilter, showOverview, statusFilter, dateFilter, diseaseLocations }) => {
  const map = useMap();
  const [currentZoom, setCurrentZoom] = useState(map.getZoom());

  useEffect(() => {
    const handleZoom = () => setCurrentZoom(map.getZoom());
    map.on('zoomend', handleZoom);
    return () => map.off('zoomend', handleZoom);
  }, [map]);

  useEffect(() => {
    const timer = setTimeout(() => {
      map.invalidateSize();
    }, 100);
    return () => clearTimeout(timer);
  }, [map]);

  const filterLocations = (locations: any[]) => {
    return locations.filter(location => {
      if (severityFilter !== 'all' && location.severity !== severityFilter) return false;
      
      if (statusFilter !== 'all' && location.status !== statusFilter) return false;
      
      if (dateFilter.start || dateFilter.end) {
        const reportDate = new Date(location.dateReported);
        if (dateFilter.start && reportDate < new Date(dateFilter.start)) return false;
        if (dateFilter.end && reportDate > new Date(dateFilter.end)) return false;
      }
      
      return true;
    });
  };

  useEffect(() => {
    const updateLayers = () => {
      map.eachLayer((layer: any) => {
        if (layer.options?.customLayer) map.removeLayer(layer);
      });

      if (showOverview || currentZoom <= 13) {
        const severityGroups: { [key: string]: [number, number, number][] } = {
          mild: [],
          moderate: [],
          severe: []
        };
        
        Object.entries(diseaseLocations).forEach(([diseaseKey, locations]) => {
          const filter = diseaseFilters[diseaseKey as keyof typeof diseaseFilters];
          if (filter?.visible) {
            filterLocations(locations).forEach(location => {
              const severity = location.severity;
              if (severityGroups[severity]) {
                severityGroups[severity].push([location.lat, location.lng, 1.0]);
              }
            });
          }
        });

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
      } else {
        Object.entries(diseaseLocations).forEach(([diseaseKey, locations]) => {
          const filter = diseaseFilters[diseaseKey as keyof typeof diseaseFilters];
          if (filter?.visible) {
            filterLocations(locations).forEach(location => {
              const color = severityColors[location.severity as keyof typeof severityColors];
              const circle = L.circle([location.lat, location.lng], {
                color: 'transparent',
                fillColor: color,
                fillOpacity: 0.8,
                stroke: false,
                radius: 30,
              });
              circle.options.customLayer = true;
              circle.addTo(map);
            });
          }
        });
      }
    };

    requestAnimationFrame(updateLayers);
  }, [map, currentZoom, diseaseFilters, severityFilter, showOverview, statusFilter, dateFilter, diseaseLocations]);

  return null;
};

const SeverityPins: React.FC<{ 
  diseaseFilters: any;
  showPins: boolean;
  severityFilter: 'all' | 'mild' | 'moderate' | 'severe';
  statusFilter: 'all' | 'pending' | 'treated' | 'archived';
  dateFilter: { start: string; end: string };
  diseaseLocations: DiseaseLocations;
}> = ({ diseaseFilters, showPins, severityFilter, statusFilter, dateFilter, diseaseLocations }) => {
  const [geocodedLocations, setGeocodedLocations] = useState<Map<string, string>>(new Map());

  if (!showPins) return null;

  const filterLocations = (locations: any[]) => {
    return locations.filter(location => {
      if (severityFilter !== 'all' && location.severity !== severityFilter) return false;
      
      if (statusFilter !== 'all' && location.status !== statusFilter) return false;
      
      if (dateFilter.start || dateFilter.end) {
        const reportDate = new Date(location.dateReported);
        if (dateFilter.start && reportDate < new Date(dateFilter.start)) return false;
        if (dateFilter.end && reportDate > new Date(dateFilter.end)) return false;
      }
      
      return true;
    });
  };

  const getMarkerIcon = (severity: string, diseaseType: string) => {
    const colors = {
      bacterialLeafBlight: '#1F9CA7',
      brownSpot: '#2ED3A0',
      tungro: '#FFD93D',
      sheathBlight: '#FF8C42',
      leafBlast: '#FF5A5F',
    };    
    
    const color = colors[diseaseType as keyof typeof colors] || '#6b7280';

    return L.divIcon({
      className: 'custom-marker',
      html: `
        <div style="position: relative; display: flex; align-items: center; justify-content: center;">
          <div style="width: 20px; height: 20px; background: radial-gradient(ellipse 50% 30% at 35% 25%, rgba(255,255,255,0.8), rgba(255,255,255,0.4) 30%, transparent 50%), radial-gradient(ellipse 80% 80% at 50% 50%, ${color}ff, ${color}cc 60%, ${color}99); border-radius: 50%; border: 1px solid rgba(0,0,0,0.15); box-shadow: 0 4px 8px rgba(0,0,0,0.25), 0 1px 2px rgba(0,0,0,0.4), inset -1px -2px 3px rgba(0,0,0,0.15), inset 1px 1px 2px rgba(255,255,255,0.3); position: relative; z-index: 2;">
            <div style="position: absolute; top: 2px; left: 3px; width: 6px; height: 6px; background: radial-gradient(circle, rgba(255,255,255,0.9) 0%, rgba(255,255,255,0.3) 70%, transparent); border-radius: 50%; z-index: 3;"></div>
          </div>
          <div style="position: absolute; bottom: -12px; width: 3px; height: 14px; background: linear-gradient(to bottom, #666 0%, #555 20%, #444 50%, #333 80%, #222 100%); border-radius: 0 0 50% 50%; box-shadow: 1px 0 1px rgba(0,0,0,0.3), -1px 0 1px rgba(255,255,255,0.1); z-index: 1;"></div>
          <div style="position: absolute; bottom: -13px; width: 1px; height: 2px; background: #111; left: 50%; transform: translateX(-50%); z-index: 1;"></div>
        </div>
      `,
      iconSize: [24, 35],
      iconAnchor: [12, 35],
    });   
  };

  const formatDiseaseName = (diseaseKey: string) => {
    if (diseaseKey === 'leafBlast') return 'Rice Blast';
    return diseaseKey.replace(/([A-Z])/g, ' $1').trim();
  };

  const handlePopupOpen = async (lat: number, lng: number, locationKey: string, fallbackBarangay: string) => {
    if (!geocodedLocations.has(locationKey)) {
      const barangay = await reverseGeocode(lat, lng, fallbackBarangay);
      setGeocodedLocations(prev => new Map(prev).set(locationKey, barangay || fallbackBarangay));
    }
  };

  const markers: JSX.Element[] = [];
  
  Object.entries(diseaseLocations).forEach(([diseaseKey, locations]) => {
    const filter = diseaseFilters[diseaseKey as keyof typeof diseaseFilters];
    if (filter?.visible) {
      filterLocations(locations).forEach((location, index) => {
        const locationKey = `${diseaseKey}-${index}-${location.lat}-${location.lng}`;
        const geocodedBarangay = geocodedLocations.get(locationKey);
        
        markers.push(
          <Marker
            key={locationKey}
            position={[location.lat, location.lng]}
            icon={getMarkerIcon(location.severity, diseaseKey)}
            eventHandlers={{
              popupopen: () => handlePopupOpen(location.lat, location.lng, locationKey, location.barangay)
            }}
          >
            <Popup>
              <div className="text-sm">
                <h3 className="font-bold text-blue-700 capitalize">
                  {formatDiseaseName(diseaseKey)}
                </h3>
                {location.farmerName && (
                  <p><strong>Farmer:</strong> {formatFarmerName(location.farmerName)}</p>
                )}
                <p><strong>Location (GPS-based):</strong> {
                  geocodedBarangay ? (
                    <span className="text-green-700 font-semibold">{geocodedBarangay}</span>
                  ) : location.barangay ? (
                    <span className="text-green-700 font-semibold">{location.barangay}</span>
                  ) : (
                    <span className="text-gray-500 italic">Loading location...</span>
                  )
                }</p>
                <p className="text-xs text-gray-500">
                  <strong>Coordinates:</strong> {location.lat.toFixed(6)}, {location.lng.toFixed(6)}
                </p>
                <p><strong>Severity:</strong> <span className={`font-semibold ${
                  location.severity === 'severe' ? 'text-red-600' :
                  location.severity === 'moderate' ? 'text-orange-600' : 
                  location.severity === 'mild' ? 'text-yellow-600' : 'text-green-600'
                }`}>{location.severity}</span></p>
                <p><strong>Extent of Damage:</strong> {location.damagePercentage ? (location.damagePercentage.includes('%') ? location.damagePercentage : `${location.damagePercentage}%`) : 'N/A'}</p>
                <p><strong>Status:</strong> <span className={`font-semibold ${
                  location.status === 'pending' ? 'text-orange-600' : 
                  location.status === 'treated' ? 'text-green-600' : 'text-gray-600'
                }`}>{location.status}</span></p>
                <p><strong>Date Reported:</strong> {new Date(location.dateReported).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</p>
                {location.dateResolved && (
                  <p><strong>Date Resolved:</strong> {new Date(location.dateResolved).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</p>
                )}
                {location.dateArchived && (
                  <p><strong>Date Archived:</strong> {new Date(location.dateArchived).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })}</p>
                )}
              </div>
            </Popup>
          </Marker>
        );
      });
    }
  });

  return <>{markers}</>;
};

const FilterPanelContent: React.FC<{
  diseaseFilters: any;
  severityFilter: 'all' | 'mild' | 'moderate' | 'severe';
  showPins: boolean;
  showOverview: boolean;
  statusFilter: 'all' | 'pending' | 'treated' | 'archived';
  dateFilter: { start: string; end: string };
  toggleAllDiseases: () => void;
  toggleDisease: (disease: keyof typeof diseaseFilters) => void;
  changeSeverityFilter: (severity: 'all' | 'mild' | 'moderate' | 'severe') => void;
  changeStatusFilter: (status: 'all' | 'pending' | 'treated' | 'archived') => void;
  changeDateFilter: (filter: { start: string; end: string }) => void;
  setShowPins: (show: boolean) => void;
  stats: any;
}> = ({ 
  diseaseFilters, 
  severityFilter, 
  showPins, 
  statusFilter,
  dateFilter,
  toggleAllDiseases, 
  toggleDisease, 
  changeSeverityFilter,
  changeStatusFilter,
  changeDateFilter,
  setShowPins, 
  stats 
}) => {
  const diseaseNames = {
    brownSpot: "Brown Spot",
    sheathBlight: "Sheath Blight",
    tungro: "Tungro",
    leafBlast: "Rice Blast",
    bacterialLeafBlight: "Bacterial Leaf Blight"
  };

  return (
    <>
      <div className="bg-[#54804f] text-white p-4 flex-shrink-0 rounded-none sm:rounded-t-xl">
        <div className="flex items-center space-x-3">
          <Activity className="w-5 h-5" />
          <h3 className="font-bold text-lg">Crop Health Status</h3>
        </div>
        <p className="text-green-100 text-sm mt-1">Tayabas City - Severity Map</p>
      </div>
      
      <div className="overflow-y-auto flex-1 scrollbar-thin scrollbar-thumb-gray-300 scrollbar-track-gray-100">
        
        <div className="p-4 border-b border-gray-200">
          <h4 className="text-gray-800 font-semibold mb-3 flex items-center">
            <span className="w-2 h-2 bg-blue-500 rounded-full mr-2"></span>
            Current Status Overview
          </h4>
          <div className="grid grid-cols-2 gap-2">
            <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
              <div className="flex items-center space-x-2">
                <div className="w-3 h-3 bg-yellow-500 rounded-full"></div>
                <span className="text-sm font-medium text-yellow-800">Mild</span>
              </div>
              <div className="text-xl font-bold text-yellow-600 mt-1">{stats.mild}</div>
            </div>
            <div className="bg-orange-50 border border-orange-200 rounded-lg p-3">
              <div className="flex items-center space-x-2">
                <div className="w-3 h-3 bg-orange-500 rounded-full"></div>
                <span className="text-sm font-medium text-orange-800">Moderate</span>
              </div>
              <div className="text-xl font-bold text-orange-600 mt-1">{stats.moderate}</div>
            </div>
            <div className="bg-red-50 border border-red-200 rounded-lg p-3">
              <div className="flex items-center space-x-2">
                <div className="w-3 h-3 bg-red-500 rounded-full"></div>
                <span className="text-sm font-medium text-red-800">Severe</span>
              </div>
              <div className="text-xl font-bold text-red-600 mt-1">{stats.severe}</div>
            </div>
          </div>
        </div>

        <div className="p-4 border-b border-gray-200">
          <h4 className="text-gray-800 font-semibold flex items-center mb-3">
            <span className="w-2 h-2 bg-purple-500 rounded-full mr-2"></span>
            Display Controls
          </h4>

          <button
            onClick={toggleAllDiseases}
            className={`w-full px-4 py-2.5 rounded-lg font-medium transition-all duration-200 mb-3 flex items-center justify-center space-x-2 ${
              Object.values(diseaseFilters).some((f: any) => f.visible)
                ? 'bg-red-500 hover:bg-red-600 text-white'
                : 'bg-green-500 hover:bg-green-600 text-white'
            }`}
          >
            <Sliders className="w-4 h-4" />
            <span>{Object.values(diseaseFilters).some((f: any) => f.visible) ? 'Hide All Layers' : 'Show All Layers'}</span>
          </button>

          <button
            onClick={() => setShowPins(!showPins)}
            className={`w-full px-4 py-2.5 rounded-lg font-medium transition-all duration-200 mb-3 flex items-center justify-center space-x-2 ${
              showPins ? 'bg-blue-500 hover:bg-blue-600 text-white' : 'bg-gray-400 hover:bg-gray-500 text-white'
            }`}
          >
            <MapPin className="w-4 h-4" />
            <span>{showPins ? 'Hide Location Pins' : 'Show Location Pins'}</span>
          </button>

          <div className="mb-3">
            <p className="text-xs text-gray-600 mb-2">Filter by Severity:</p>
            <div className="grid grid-cols-3 gap-1">
              {['all', 'mild', 'moderate', 'severe'].map((sev) => (
                <button
                  key={sev}
                  onClick={() => changeSeverityFilter(sev as any)}
                  className={`text-xs px-2 py-2 rounded font-medium transition-colors ${
                    severityFilter === sev 
                      ? sev === 'all' ? 'bg-[#3B82F6] text-white' :
                        sev === 'mild' ? 'bg-yellow-500 text-white' :
                        sev === 'moderate' ? 'bg-orange-500 text-white' : 'bg-red-500 text-white'
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {sev.charAt(0).toUpperCase() + sev.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="mb-3">
            <p className="text-xs text-gray-600 mb-2">Filter by Status:</p>
            <div className="grid grid-cols-3 gap-1">
              {['all', 'pending', 'treated', 'archived'].map((stat) => (
                <button
                  key={stat}
                  onClick={() => changeStatusFilter(stat as any)}
                  className={`text-xs px-2 py-2 rounded font-medium transition-colors ${
                    statusFilter === stat 
                      ? stat === 'all' ? 'bg-[#3B82F6] text-white' :
                        stat === 'pending' ? 'bg-[#EE8345] text-white' : 
                        stat === 'treated' ? 'bg-[#22C55E] text-white' : 'bg-[#6B7280] text-white'
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                >
                  {stat.charAt(0).toUpperCase() + stat.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs text-gray-600 mb-2">Filter by Date Range:</p>
            <div className="space-y-2">
              <div className="flex space-x-4">
                <div className="flex-1">
                  <label className="text-xs text-gray-500 block mb-1">From:</label>
                  <input
                    type="date"
                    value={dateFilter.start}
                    max={new Date().toISOString().split('T')[0]}
                    onChange={(e) =>
                      changeDateFilter({ ...dateFilter, start: e.target.value })
                    }
                    className="w-full px-2 py-1.5 text-xs border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="flex-1">
                  <label className="text-xs text-gray-500 block mb-1">To:</label>
                  <input
                    type="date"
                    value={dateFilter.end}
                    max={new Date().toISOString().split('T')[0]}
                    onChange={(e) =>
                      changeDateFilter({ ...dateFilter, end: e.target.value })
                    }
                    className="w-full px-2 py-1.5 text-xs border border-gray-300 rounded focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>

              <button
                onClick={() => changeDateFilter({ start: "", end: "" })}
                disabled={!dateFilter.start && !dateFilter.end}
                className="w-full text-xs px-2 py-1.5 bg-gray-200 hover:bg-gray-300 disabled:opacity-50 disabled:cursor-not-allowed text-gray-700 rounded transition-colors"
              >
                Clear Date Filter
              </button>
            </div>
          </div>

        </div>

        <div className="p-4">
          <div className="mb-3">
            <h4 className="text-gray-800 font-semibold flex items-center">
              <span className="w-2 h-2 bg-orange-500 rounded-full mr-2"></span>
              Area Types & Diseases
            </h4>
            <p className="text-xs text-gray-500 mt-2 italic">Toggle individual layer visibility</p>
          </div>
          
          <div className="space-y-3">
          {Object.entries(diseaseFilters).map(([key, filter]: [string, any]) => {
            const colorMap: { [key: string]: string } = {
              bacterialLeafBlight: 'from-[#3AC0CC] to-[#1F9CA7]',
              brownSpot: 'from-[#4FE3B3] to-[#2ED3A0]',
              tungro: 'from-[#FFE867] to-[#FFD93D]',
              sheathBlight: 'from-[#FFA75E] to-[#FF8C42]',
              leafBlast: 'from-[#FF7A7E] to-[#FF5A5F]',
            };            
                        
              return (
                <div key={key} className={`border rounded-xl p-3 transition-all duration-200 ${
                  filter.visible ? 'border-blue-200 bg-blue-50' : 'border-gray-200 bg-white hover:border-gray-300'
                }`}>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <div className={`w-3 h-3 bg-gradient-to-br ${colorMap[key] || 'from-gray-500 to-gray-600'} rounded flex-shrink-0`}></div>
                      <div>
                        <span className="text-sm font-medium text-gray-800 block">
                          {diseaseNames[key as keyof typeof diseaseNames]}
                        </span>
                      </div>
                    </div>
                    <button
                      onClick={() => toggleDisease(key as keyof typeof diseaseFilters)}
                      className={`relative w-9 h-5 rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-1 ${
                        filter.visible ? 'bg-blue-600' : 'bg-gray-300'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform duration-200 ${
                          filter.visible ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
      
      <div className="p-3 bg-gray-50 rounded-b-xl border-t border-gray-200 flex-shrink-0">
        <div className="text-xs text-gray-600">
          <h5 className="font-semibold mb-2">Severity Legend:</h5>
          <div className="flex justify-between items-center space-x-1">
            <div className="flex items-center">
              <div className="w-3 h-3 bg-yellow-500 rounded mr-1"></div>
              <span>Mild</span>
            </div>
            <div className="flex items-center">
              <div className="w-3 h-3 bg-orange-500 rounded mr-1"></div>
              <span>Moderate</span>
            </div>
            <div className="flex items-center">
              <div className="w-3 h-3 bg-red-500 rounded mr-1"></div>
              <span>Severe</span>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};

interface MapPageProps {
  db: Firestore;
  isCollapsed?: boolean;
}

const MapPage: React.FC<MapPageProps> = ({ db, isCollapsed = false }) => {
  const [diseaseFilters, setDiseaseFilters] = useState({
    brownSpot: { visible: true, severity: 'moderate' as const },
    sheathBlight: { visible: true, severity: 'moderate' as const },
    tungro: { visible: true, severity: 'moderate' as const },
    leafBlast: { visible: true, severity: 'moderate' as const },
    bacterialLeafBlight: { visible: true, severity: 'moderate' as const },
  });
  const [severityFilter, setSeverityFilter] = useState<'all' | 'mild' | 'moderate' | 'severe'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'treated' | 'archived'>('all');
  const [dateFilter, setDateFilter] = useState({ start: '', end: '' });
  const [showPins, setShowPins] = useState(true);
  const [showOverview, setShowOverview] = useState(true);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [diseaseLocations, setDiseaseLocations] = useState<DiseaseLocations>({
    brownSpot: [],
    sheathBlight: [],
    tungro: [],
    leafBlast: [],
    bacterialLeafBlight: [],
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchScans();
  }, [db]);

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

      const locations: DiseaseLocations = {
        brownSpot: [],
        sheathBlight: [],
        tungro: [],
        leafBlast: [],
        bacterialLeafBlight: [],
      };

      const geocodePromises: Promise<void>[] = [];
      const userScansCount: { [userId: string]: number } = {};
      const userBarangayCache: { [userId: string]: string } = {};

      console.log('=== ALL SCANS FROM DATABASE ===');
      
      // Process scans
      for (const docSnapshot of snapshot.docs) {
        const data = docSnapshot.data();
        const docPath = docSnapshot.ref.path;
        const userId = docPath.split('/')[1]; // Extract userId from path like "users/{userId}/scans/{scanId}"
        
        // Count scans per user
        if (userId) {
          userScansCount[userId] = (userScansCount[userId] || 0) + 1;
        }
        
        // Fetch user barangay if not in cache and scan doesn't have barangay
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
        
        const diseaseName = (data.diseaseName || '').toLowerCase().replace(/\s+/g, '');
        const severity = (data.severity || 'unknown').toLowerCase();
        
        let diseaseKey: keyof DiseaseLocations | null = null;
        if (diseaseName.includes('brownspot')) diseaseKey = 'brownSpot';
        else if (diseaseName.includes('sheathblight')) diseaseKey = 'sheathBlight';
        else if (diseaseName.includes('tungro')) diseaseKey = 'tungro';
        else if (diseaseName.includes('leafblast') || diseaseName.includes('riceblast')) diseaseKey = 'leafBlast';
        else if (diseaseName.includes('bacterialleafblight')) diseaseKey = 'bacterialLeafBlight';

        if (!diseaseKey) continue;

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

        // Normalize status values (e.g., "archive" -> "archived") for consistent filtering
        const rawStatus = (data.status || 'pending').toLowerCase();
        const normalizedStatus = rawStatus === 'archive' ? 'archived' : rawStatus;

        const rawDamage = (typeof data.damagePercentage !== 'undefined' ? data.damagePercentage : data.damage_percentage);
        const normalizedDamage = typeof rawDamage === 'number' ? `${rawDamage}` : (typeof rawDamage === 'string' ? rawDamage.trim() : undefined);

        // Determine barangay to use: scan barangay or user barangay
        const barangayToUse = data.barangay || (userId ? userBarangayCache[userId] : null);
        
        // Skip if no barangay available
        if (!barangayToUse) {
          console.warn(`No barangay available for scan ${docSnapshot.id}, skipping...`);
          continue;
        }

        // If coordinates exist, use them directly
        if (data.latitude && data.longitude) {
          const locationData: LocationData = {
            lat: data.latitude,
            lng: data.longitude,
            severity: severity,
            barangay: barangayToUse,
            damagePercentage: normalizedDamage,
            status: normalizedStatus,
            dateReported: new Date(dateScannedValue).toISOString(),
            farmerName: data.farmerName || undefined,
          };
          locations[diseaseKey].push(locationData);
        } 
        // If no coordinates but barangay exists, geocode it
        else {
          const promise = forwardGeocode(barangayToUse).then(coords => {
            if (coords) {
              const locationData: LocationData = {
                lat: coords.lat,
                lng: coords.lng,
                severity: severity,
                barangay: barangayToUse,
                damagePercentage: normalizedDamage,
                status: normalizedStatus,
                dateReported: new Date(dateScannedValue).toISOString(),
                farmerName: data.farmerName || undefined,
              };
              locations[diseaseKey].push(locationData);
              console.log(`Geocoded ${barangayToUse} to`, coords);
            } else {
              console.warn(`Could not geocode barangay: ${barangayToUse}`);
            }
          });
          geocodePromises.push(promise);
        }
      }

      // Wait for all geocoding to complete
      await Promise.all(geocodePromises);

      console.log('\n=== SCANS COUNT PER USER ===');
      Object.entries(userScansCount).forEach(([userId, count]) => {
        console.log(`User ${userId}: ${count} scans`);
      });
      console.log(`Total users with scans: ${Object.keys(userScansCount).length}`);
      console.log(`Total scans across all users: ${snapshot.size}`);

      console.log('\n=== PROCESSED LOCATIONS BY DISEASE ===');
      console.log('Brown Spot:', locations.brownSpot.length, 'locations');
      console.log('Sheath Blight:', locations.sheathBlight.length, 'locations');
      console.log('Tungro:', locations.tungro.length, 'locations');
      console.log('Leaf Blast:', locations.leafBlast.length, 'locations');
      console.log('Bacterial Leaf Blight:', locations.bacterialLeafBlight.length, 'locations');
      console.log('Total locations:', 
        locations.brownSpot.length + 
        locations.sheathBlight.length + 
        locations.tungro.length + 
        locations.leafBlast.length + 
        locations.bacterialLeafBlight.length
      );
      console.log('Detailed locations:', locations);

      setDiseaseLocations(locations);
    } catch (error) {
      console.error('Error fetching scans:', error);
    } finally {
      setLoading(false);
    }
  };

  const toggleAllDiseases = () => {
    const hasVisible = Object.values(diseaseFilters).some(f => f.visible);
    setDiseaseFilters(prev => {
      const updated = { ...prev };
      Object.keys(updated).forEach(key => {
        updated[key as keyof typeof updated] = {
          ...updated[key as keyof typeof updated],
          visible: !hasVisible,
        };
      });
      return updated;
    });
  };

  const toggleDisease = (disease: keyof typeof diseaseFilters) => {
    setDiseaseFilters(prev => ({
      ...prev,
      [disease]: { ...prev[disease], visible: !prev[disease].visible }
    }));
  };

  const getSeverityStats = () => {
    const stats = { mild: 0, moderate: 0, severe: 0, total: 0 };
    
    Object.entries(diseaseLocations).forEach(([diseaseKey, locations]) => {
      const filter = diseaseFilters[diseaseKey as keyof typeof diseaseFilters];
      if (filter?.visible) {
        locations.forEach(location => {
          if (severityFilter !== 'all' && location.severity !== severityFilter) return;
          
          if (statusFilter !== 'all' && location.status !== statusFilter) return;
          
          if (dateFilter.start || dateFilter.end) {
            const reportDate = new Date(location.dateReported);
            if (dateFilter.start && reportDate < new Date(dateFilter.start)) return;
            if (dateFilter.end && reportDate > new Date(dateFilter.end)) return;
          }
          
          stats[location.severity as keyof typeof stats]++;
          stats.total++;
        });
      }
    });
    
    return stats;
  };

  const stats = getSeverityStats();

  if (loading) {
    return (
      <div className={`fixed inset-0 transition-all duration-300 ease-in-out overflow-hidden ${
        isCollapsed ? 'lg:ml-16' : 'lg:ml-64'
      } flex items-center justify-center bg-gray-100`}>
        <div className="flex flex-col items-center justify-center">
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

  return (
    <div className={`fixed inset-0 transition-all duration-300 ease-in-out overflow-hidden ${
      isCollapsed ? 'lg:ml-16' : 'lg:ml-64'
    }`}>
      <MapContainer
        center={[14.0268, 121.5920]}
        zoom={12}
        className="w-full h-full"
        style={{ height: '100vh', width: '100%' }}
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
        
        <UnifiedSeverityLayer 
          diseaseFilters={diseaseFilters} 
          severityFilter={severityFilter}
          showOverview={showOverview}
          statusFilter={statusFilter}
          dateFilter={dateFilter}
          diseaseLocations={diseaseLocations}
        />
        
        <SeverityPins 
          diseaseFilters={diseaseFilters}
          showPins={showPins}
          severityFilter={severityFilter}
          statusFilter={statusFilter}
          dateFilter={dateFilter}
          diseaseLocations={diseaseLocations}
        />
      </MapContainer>

      <button
        onClick={() => setIsMobileMenuOpen(true)}
        className="fixed top-4 left-4 z-[1001] bg-[#54804f] text-white p-3 rounded-lg shadow-lg lg:hidden hover:bg-[#4a7245] transition-colors"
      >
        <Menu className="w-6 h-6" />
      </button>

      <div className="absolute top-2 left-2 bottom-2 z-[1000] bg-white rounded-xl shadow-xl border border-gray-200 w-73 flex-col hidden lg:flex">
        <FilterPanelContent
          diseaseFilters={diseaseFilters}
          severityFilter={severityFilter}
          showPins={showPins}
          showOverview={showOverview}
          statusFilter={statusFilter}
          dateFilter={dateFilter}
          toggleAllDiseases={toggleAllDiseases}
          toggleDisease={toggleDisease}
          changeSeverityFilter={setSeverityFilter}
          changeStatusFilter={setStatusFilter}
          changeDateFilter={setDateFilter}
          setShowPins={setShowPins}
          stats={stats}
        />
      </div>

      {isMobileMenuOpen && (
        <>
          <div 
            className="fixed inset-0 bg-black bg-opacity-50 z-[1100] lg:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
          />
          
          <div className="fixed inset-y-0 left-0 w-80 max-w-[90vw] bg-white z-[1101] flex flex-col lg:hidden shadow-2xl">
            <FilterPanelContent
              diseaseFilters={diseaseFilters}
              severityFilter={severityFilter}
              showPins={showPins}
              showOverview={showOverview}
              statusFilter={statusFilter}
              dateFilter={dateFilter}
              toggleAllDiseases={toggleAllDiseases}
              toggleDisease={toggleDisease}
              changeSeverityFilter={setSeverityFilter}
              changeStatusFilter={setStatusFilter}
              changeDateFilter={setDateFilter}
              setShowPins={setShowPins}
              stats={stats}
            />
          </div>
        </>
      )}
    </div>
  );
};

export default MapPage;