import React, { useState, useEffect } from 'react';
import { Plus, Bell, Search, ArrowLeft, X, Settings, AlertTriangle, Calendar, Loader, Trash2, CheckCircle, XCircle, AlertCircle, Eye } from 'lucide-react';
import { Firestore, collection, addDoc, getDocs, query, orderBy, Timestamp, doc, getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import { getStorage, ref, uploadBytesResumable, getDownloadURL } from 'firebase/storage';

interface Announcement {
  id: string;
  title: string;
  content: string;
  timestamp: Timestamp;
  location?: string;
  publishedDate?: string;
  imageUrl?: string;
  imageUrls?: string[];
  createdBy?: string;
  createdAt?: Timestamp;
}

interface AnnouncementListProps {
  db: Firestore;
  user?: any;
  currentUser?: any;
}

interface Toast {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

type View = 'list' | 'create' | 'detail';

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

const AnnouncementList: React.FC<AnnouncementListProps> = ({ db, user, currentUser }) => {
  const [currentView, setCurrentView] = useState<View>('list');
  const [selectedAnnouncementId, setSelectedAnnouncementId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState('');
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [announcementToDelete, setAnnouncementToDelete] = useState<Announcement | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [selectedAnnouncements, setSelectedAnnouncements] = useState<string[]>([]);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [showImageModal, setShowImageModal] = useState(false);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);
  
  const [formData, setFormData] = useState({
    title: '',
    description: ''
  });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadedFileUrl, setUploadedFileUrl] = useState<string>('');  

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

  useEffect(() => {
    fetchAnnouncements();
  }, [db]);

  const fetchAnnouncements = async () => {
    try {
      setLoading(true);
      const announcementsRef = collection(db, 'announcements');
      const q = query(announcementsRef, orderBy('createdAt', 'desc'));
      const querySnapshot = await getDocs(q);
      
      const fetchedAnnouncements: Announcement[] = [];
      querySnapshot.forEach((doc) => {
        const data = doc.data();
        fetchedAnnouncements.push({
          id: doc.id,
          title: data.title || '',
          content: data.content || '',
          timestamp: data.timestamp || data.createdAt,
          location: data.location || 'General Advisory',
          publishedDate: data.publishedDate || formatDate(data.createdAt),
          imageUrl: data.imageUrl || '',
          imageUrls: data.imageUrls || (data.imageUrl ? [data.imageUrl] : []),
          createdBy: data.createdBy || '',
          createdAt: data.createdAt
        });
      });
      
      setAnnouncements(fetchedAnnouncements);
    } catch (error) {
      console.error('Error fetching announcements:', error);
      showToast('Failed to load announcements', 'error');
    } finally {
      setLoading(false);
    }
  };

  const formatDate = (timestamp: Timestamp | undefined) => {
    if (!timestamp) return new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
    const date = timestamp.toDate();
    return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });
  };

  const getTimeAgo = (timestamp: Timestamp) => {
    const now = new Date();
    const date = timestamp.toDate();
    const diffInMs = now.getTime() - date.getTime();
    const diffInDays = Math.floor(diffInMs / (1000 * 60 * 60 * 24));
    
    if (diffInDays === 0) return 'Today';
    if (diffInDays === 1) return '1 day ago';
    if (diffInDays < 7) return `${diffInDays} days ago`;
    if (diffInDays < 14) return '1 week ago';
    if (diffInDays < 30) return `${Math.floor(diffInDays / 7)} weeks ago`;
    return formatDate(timestamp);
  };

  const filteredAnnouncements = announcements.filter((announcement) => {
    const matchesSearch =
      announcement.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
      announcement.content.toLowerCase().includes(searchTerm.toLowerCase());
    
    const matchesDate = true;
    
    return matchesSearch && matchesDate;
  });

  const handleCreateNew = () => {
    setCurrentView('create');
    setFormData({ title: '', description: '' });
    setSelectedFile(null);
    setUploadedFileUrl('');
    setUploadProgress(0);
  };
  

  const handleAnnouncementClick = async (id: string) => {
    console.log('Clicking announcement with id:', id);
    console.log('Current announcements:', announcements);
    const announcement = announcements.find(a => a.id === id);
    console.log('Found announcement:', announcement);
    
    if (!announcement) {
      console.error('Announcement not found for id:', id);
      showToast('Announcement not found', 'error');
      return;
    }
    
    // Update both states together
    setSelectedAnnouncementId(id);
    setCurrentView('detail');
    
    if ((currentUser?.uid || currentUser?.id) && announcement) {
      await logAdminActivity(
        db,
        currentUser.uid || currentUser.id,
        `Viewed announcement: ${announcement.title}`,
        { 
          announcementId: id,
          announcementTitle: announcement.title,
          timestamp: new Date().toISOString() 
        }
      );
    }
  };

  // Bulk Selection Functions
  const toggleAnnouncementSelection = (announcementId: string) => {
    setSelectedAnnouncements(prev =>
      prev.includes(announcementId)
        ? prev.filter(id => id !== announcementId)
        : [...prev, announcementId]
    );
  };

  const toggleSelectAll = () => {
    if (selectedAnnouncements.length === filteredAnnouncements.length) {
      setSelectedAnnouncements([]);
    } else {
      setSelectedAnnouncements(filteredAnnouncements.map(announcement => announcement.id));
    }
  };

  const clearSelections = () => {
    setSelectedAnnouncements([]);
  };

  const handleBulkDelete = () => {
    if (selectedAnnouncements.length === 0) {
      showToast('Please select announcements to delete', 'info');
      return;
    }
    setShowBulkDeleteModal(true);
  };

  const confirmBulkDelete = async () => {
    if (selectedAnnouncements.length === 0) return;

    try {
      const deletePromises = selectedAnnouncements.map(async (announcementId) => {
        const announcement = announcements.find(a => a.id === announcementId);
        if (announcement) {
          await deleteDoc(doc(db, 'announcements', announcementId));
          return announcement;
        }
        return null;
      });

      const deletedAnnouncements = await Promise.all(deletePromises);
      const successfulDeletes = deletedAnnouncements.filter(a => a !== null);

      setAnnouncements(prev => prev.filter(a => !selectedAnnouncements.includes(a.id)));

      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Bulk deleted ${successfulDeletes.length} announcements`,
          {
            deletedAnnouncementIds: selectedAnnouncements,
            deletedAnnouncements: successfulDeletes.map(a => ({
              id: a?.id,
              title: a?.title
            })),
            timestamp: new Date().toISOString()
          }
        );
      }

      setShowBulkDeleteModal(false);
      setSelectedAnnouncements([]);
      showToast(`Successfully deleted ${successfulDeletes.length} announcement(s)`, 'success');
    } catch (error) {
      console.error('Error in bulk delete:', error);
      showToast('Failed to delete some announcements. Please try again.', 'error');
    }
  };

  const handleDeleteClick = (announcement: Announcement, e: React.MouseEvent) => {
    e.stopPropagation();
    setAnnouncementToDelete(announcement);
    setShowDeleteModal(true);
  };

  const confirmDelete = async () => {
    if (!announcementToDelete) return;

    try {
      await deleteDoc(doc(db, 'announcements', announcementToDelete.id));
      
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Deleted announcement: ${announcementToDelete.title}`,
          { 
            announcementId: announcementToDelete.id,
            title: announcementToDelete.title,
            timestamp: new Date().toISOString() 
          }
        );
      }

      setAnnouncements(announcements.filter(a => a.id !== announcementToDelete.id));
      setShowDeleteModal(false);
      showToast(`"${announcementToDelete.title}" has been deleted successfully`, 'success');
      setAnnouncementToDelete(null);
      
      if (selectedAnnouncementId === announcementToDelete.id) {
        setCurrentView('list');
        setSelectedAnnouncementId(null);
      }
    } catch (error) {
      console.error('Error deleting announcement:', error);
      showToast('Failed to delete announcement. Please try again.', 'error');
    }
  };

  const handleBack = () => {
    setCurrentView('list');
    setSelectedAnnouncementId(null);
    setFormData({ title: '', description: '' });
    setSelectedFile(null);
    setUploadedFileUrl('');
    setUploadProgress(0);
  };  

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
  
    // Validate file size
    if (file.size > 10 * 1024 * 1024) {
      showToast('File size should not exceed 10MB', 'error');
      return;
    }
  
    // Set single file
    setSelectedFile(file);
    
    // Create preview URL
    const url = URL.createObjectURL(file);
    console.log('Created preview URL:', url, 'for file:', file.name);
    setUploadedFileUrl(url);
  };  

  const handleFileRemove = () => {
    setSelectedFile(null);
    setUploadedFileUrl('');
  };  

  const uploadImageToStorage = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const storage = getStorage();
      const storageRef = ref(storage, `announcements/${Date.now()}_${file.name}`);
      const uploadTask = uploadBytesResumable(storageRef, file);

      uploadTask.on(
        'state_changed',
        (snapshot) => {
          const progress = (snapshot.bytesTransferred / snapshot.totalBytes) * 100;
          setUploadProgress(progress);
        },
        (error) => {
          console.error('Upload error:', error);
          reject(error);
        },
        async () => {
          const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
          resolve(downloadURL);
        }
      );
    });
  };

  const handlePublish = async () => {
    if (!formData.title.trim() || !formData.description.trim()) {
      showToast('Please fill in all required fields', 'error');
      return;
    }
  
    setUploading(true);
  
    try {
      let imageUrl = '';
      
      if (selectedFile) {
        // Upload single image
        imageUrl = await uploadImageToStorage(selectedFile);
      }
  
      const docRef = await addDoc(collection(db, 'announcements'), {
        title: formData.title.trim(),
        content: formData.description.trim(),
        imageUrl: imageUrl,
        imageUrls: imageUrl ? [imageUrl] : [],
        timestamp: Timestamp.now(),
        createdAt: Timestamp.now(),
        publishedDate: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
        createdBy: user?.email || user?.uid || 'Admin',
        createdByName: user?.displayName || 'Administrator'
      });
  
      if (currentUser?.uid || currentUser?.id) {
        await logAdminActivity(
          db,
          currentUser.uid || currentUser.id,
          `Created announcement: ${formData.title.trim()}`,
          { 
            announcementId: docRef.id,
            title: formData.title.trim(),
            hasImage: !!imageUrl,
            timestamp: new Date().toISOString() 
          }
        );
      }
  
      await fetchAnnouncements();
      showToast('Announcement published successfully!', 'success');
      handleBack();
    } catch (error) {
      console.error('Error publishing announcement:', error);
      showToast('Failed to publish announcement. Please try again.', 'error');
    } finally {
      setUploading(false);
    }
  };  

  // List View
  if (currentView === 'list') {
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

        {/* Bulk Delete Confirmation Modal */}
        {showBulkDeleteModal && selectedAnnouncements.length > 0 && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-md w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Multiple Announcements</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete{' '}
                  <strong className="text-red-600">{selectedAnnouncements.length}</strong>{' '}
                  selected announcement(s)? This action cannot be undone.
                </p>
                {selectedAnnouncements.length <= 5 && (
                  <div className="bg-gray-50 rounded-lg p-3 mb-4 text-sm">
                    <p className="font-medium text-gray-700 mb-2">Announcements to be deleted:</p>
                    <ul className="space-y-1 text-left">
                      {selectedAnnouncements.map(announcementId => {
                        const announcement = announcements.find(a => a.id === announcementId);
                        return announcement ? (
                          <li key={announcementId} className="text-gray-600">
                            • {announcement.title}
                          </li>
                        ) : null;
                      })}
                    </ul>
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
        {showDeleteModal && announcementToDelete && (
          <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-2xl p-6 max-w-sm w-full mx-4">
              <div className="text-center">
                <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
                  <Trash2 className="w-8 h-8 text-red-600" />
                </div>
                <h2 className="text-xl font-bold text-gray-800 mb-2">Delete Announcement</h2>
                <p className="text-gray-600 mb-4">
                  Are you sure you want to delete "<strong>{announcementToDelete.title}</strong>"? This action cannot be undone.
                </p>
              </div>
              <div className="flex gap-3">
                <button
                  onClick={() => {
                    setShowDeleteModal(false);
                    setAnnouncementToDelete(null);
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
        )}

        <div className="space-y-6">
          {/* Header */}
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
            <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
                <Bell className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Announcements</h1>
                <p className="text-sm sm:text-base text-gray-600">View important system announcements and updates</p>
              </div>
            </div>
            <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
          </div>

          {/* Filters and Controls */}
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4">
            <div className="flex flex-row flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[150px] sm:max-w-xs">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <input
                  type="text"
                  placeholder="Search announcements..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-10 pr-4 py-2 border border-gray-300 rounded-xl text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 w-full"
                />
              </div>

              <div className="flex flex-row items-stretch gap-3">
                <input
                  type="date"
                  value={selectedDate}
                  max={new Date().toISOString().split('T')[0]}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="border border-gray-300 rounded-xl px-3 sm:px-4 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:border-blue-500 min-w-[130px]"
                />

                <button
                  onClick={handleCreateNew}
                  className="bg-gradient-to-r from-green-500 to-green-600 hover:from-green-600 hover:to-green-700 text-white px-4 sm:px-6 py-2 rounded-xl text-xs sm:text-sm font-medium flex items-center justify-center gap-2 shadow-md transition-all duration-200 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span className="hidden sm:inline">Create New</span>
                  <span className="sm:hidden">New</span>
                </button>
              </div>
            </div>
          </div>

          {/* Bulk Selection Info */}
          {selectedAnnouncements.length > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium text-blue-800">
                  {selectedAnnouncements.length} announcement(s) selected
                </span>
                <button
                  onClick={clearSelections}
                  className="text-xs text-blue-600 hover:text-blue-700 underline"
                >
                  Clear selection
                </button>
              </div>
              <button
                onClick={handleBulkDelete}
                className="bg-red-500 hover:bg-red-600 text-white px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors shadow-md"
              >
                <Trash2 className="w-4 h-4" />
                Delete Selected
              </button>
            </div>
          )}

          {loading && (
            <div className="flex flex-col items-center justify-center py-12">
              <div className="bg-white rounded-2xl shadow-lg border border-gray-200 p-1 flex items-center justify-center">
                <img
                  src="/RiceCue_GIF.gif"
                  alt="RiceCue Loading"
                  className="w-32 h-32 object-contain"
                />
              </div>
            </div>
          )}

          {!loading && (
            <div className="space-y-3 sm:space-y-4 mt-6">
              {filteredAnnouncements.map((announcement) => {
                const isLongTitle = announcement.title.length > 50;
                const isSelected = selectedAnnouncements.includes(announcement.id);
                
                return (
                  <div
                    key={announcement.id}
                    className={`p-4 sm:p-6 rounded-2xl border bg-white transition-all duration-200 hover:shadow-lg transform hover:scale-[1.02] relative group ${
                      isSelected ? 'border-blue-500 ring-2 ring-blue-200' : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    {/* Checkbox */}
                    <div className="absolute top-4 left-4 z-10">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={(e) => {
                          e.stopPropagation();
                          toggleAnnouncementSelection(announcement.id);
                        }}
                        className="w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500 focus:ring-2 cursor-pointer"
                      />
                    </div>

                    {/* Delete Button */}
                    <button
                      onClick={(e) => handleDeleteClick(announcement, e)}
                      className="absolute top-4 right-4 z-50 opacity-0 group-hover:opacity-100 transition-opacity duration-200 p-2 bg-red-50 hover:bg-red-100 rounded-lg text-red-600 hover:text-red-700"
                      title="Delete announcement"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>

                    {/* Content - clickable area */}
                    <div 
                      onClick={() => handleAnnouncementClick(announcement.id)}
                      className="flex items-start justify-between cursor-pointer pl-8"
                    >
                      <div className="flex-1 pr-12 sm:pr-16">
                        <h3 className="text-sm sm:text-base font-bold text-gray-800 mb-2">
                          {announcement.title}
                        </h3>
                        
                        {!isLongTitle && (
                          <p className="text-xs sm:text-sm text-gray-600 leading-relaxed mb-3 sm:mb-4 line-clamp-2">
                            {announcement.content}
                          </p>
                        )}
                        
                        <div className="flex items-center space-x-2">
                          <div className="w-2 h-2 bg-orange-500 rounded-full"></div>
                          <p className="text-xs sm:text-sm font-medium text-gray-500">
                            {getTimeAgo(announcement.timestamp)}
                          </p>
                        </div>
                      </div>
                      {(announcement.imageUrls && announcement.imageUrls.length > 0) ? (
                        <div className="relative">
                          <img
                            src={announcement.imageUrls[0]}
                            alt={announcement.title}
                            className="w-16 h-16 sm:w-20 sm:h-20 object-cover rounded-lg ml-4"
                          />
                          {announcement.imageUrls.length > 1 && (
                            <div className="absolute bottom-1 right-1 bg-black bg-opacity-70 text-white text-[10px] px-1.5 py-0.5 rounded">
                              +{announcement.imageUrls.length - 1}
                            </div>
                          )}
                        </div>
                      ) : announcement.imageUrl ? (
                        <img
                          src={announcement.imageUrl}
                          alt={announcement.title}
                          className="w-16 h-16 sm:w-20 sm:h-20 object-cover rounded-lg ml-4"
                        />
                      ) : null}
                    </div>
                  </div>
                );
              })}
              {filteredAnnouncements.length === 0 && !loading && (
                <div className="text-center py-6 sm:py-8 text-gray-400">
                  <div className="flex flex-col items-center">
                    <Bell className="w-10 h-10 sm:w-12 sm:h-12 text-gray-300 mb-2" />
                    <p className="text-base sm:text-lg">No announcements found</p>
                    <p className="text-xs sm:text-sm">Try adjusting your search criteria</p>
                  </div>
                </div>
              )}
            </div>
          )}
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
  }

  // Create View
  if (currentView === 'create') {
    return (
      <div className="space-y-6">
        {/* Header */}
        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
          <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
            <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
              <Bell className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Create New Announcement</h1>
              <p className="text-sm sm:text-base text-gray-600">Fill in the details to publish a new announcement</p>
            </div>
          </div>
          <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
        </div>

        {/* Form */}
        <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 md:p-6 lg:p-8">
          {/* Back Button and Title */}
          <div className="flex items-start space-x-3 mb-6">
            <button
              onClick={handleBack}
              className="w-8 h-8 sm:w-9 sm:h-9 bg-gradient-to-br from-green-500 to-green-600 rounded-lg flex items-center justify-center hover:from-green-600 hover:to-green-700 transition-all flex-shrink-0"
            >
              <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
            </button>
            <div>
              <h2 className="text-xl md:text-2xl font-bold text-gray-900 mb-1">Announcement Details</h2>
              <p className="text-sm text-gray-600">Please fill up the form below to add a new announcement</p>
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
            {/* Left Column */}
            <div className="space-y-4 md:space-y-6">
              {/* Announcement Title */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Announcement Title<span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Ex: New Disease Detection Update"
                  value={formData.title}
                  onChange={(e) => handleInputChange('title', e.target.value)}
                  className="w-full px-3 py-2 md:px-4 md:py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 transition-colors"
                />
              </div>

              {/* Brief Description */}
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Brief Description<span className="text-red-500">*</span>
                </label>
                <textarea
                  placeholder="Enter the announcement details here..."
                  value={formData.description}
                  onChange={(e) => handleInputChange('description', e.target.value)}
                  rows={12}
                  className="w-full px-3 py-2 md:px-4 md:py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-green-500 transition-colors resize-none"
                />
              </div>
            </div>

            {/* Right Column - Single Media Upload */}
            <div className="space-y-4">
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Attach Media (Photo) - Single image only
              </label>

              {/* Upload Area with Preview Inside */}
              <div className="w-full min-h-[300px] border-2 border-dashed border-gray-300 rounded-lg p-4 overflow-hidden relative">
                {!uploadedFileUrl ? (
                  <label className="flex flex-col items-center justify-center text-center space-y-2 cursor-pointer h-[268px]">
                    <Settings className="w-8 h-8 sm:w-10 sm:h-10 text-green-500" />
                    <p className="text-gray-700 text-xs sm:text-sm font-medium">
                      Click to upload image
                    </p>
                    <p className="text-gray-500 text-[10px] sm:text-xs">
                      Max 10MB per image
                    </p>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleFileChange}
                    />
                  </label>
                ) : (
                  <>
                    {/* Image Preview */}
                    <div className="relative group mb-3">
                      <img
                        src={uploadedFileUrl}
                        alt="Preview"
                        className="w-full h-64 object-cover rounded-lg border border-gray-200"
                        onError={(e) => {
                          console.log('Image load error:', uploadedFileUrl);
                          e.currentTarget.style.display = 'none';
                        }}
                      />
                      <button
                        type="button"
                        onClick={handleFileRemove}
                        className="absolute top-2 right-2 bg-red-500 hover:bg-red-600 text-white rounded-full p-2 opacity-0 group-hover:opacity-100 transition-opacity shadow-lg"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {/* Replace Image Button */}
                    <label className="flex items-center justify-center gap-2 p-3 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:border-green-500 hover:bg-gray-50 transition-colors">
                      <Settings className="w-5 h-5 text-green-500" />
                      <span className="text-sm text-gray-600">
                        Replace image
                      </span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={handleFileChange}
                      />
                    </label>
                  </>
                )}
              </div>

              {/* Upload Progress */}
              {uploading && uploadProgress > 0 && (
                <div className="w-full bg-gray-200 rounded-full h-2.5">
                  <div
                    className="bg-green-600 h-2.5 rounded-full transition-all duration-300"
                    style={{ width: `${uploadProgress}%` }}
                  ></div>
                  <p className="text-xs text-gray-600 mt-1 text-center">{Math.round(uploadProgress)}%</p>
                </div>
              )}
            </div>
          </div>

          {/* Publish Button */}
          <div className="flex justify-center sm:justify-end mt-6 md:mt-8 pt-4 md:pt-6 border-t border-gray-200">
            <button
              onClick={handlePublish}
              disabled={uploading}
              className="w-full sm:w-auto bg-green-600 hover:bg-green-700 disabled:bg-gray-400 text-white px-6 py-2 md:px-8 md:py-3 rounded-lg font-medium transition-colors flex items-center justify-center gap-2"
            >
              {uploading ? (
                <>
                  <Loader className="w-4 h-4 animate-spin" />
                  <span>Publishing...</span>
                </>
              ) : (
                <span>Publish</span>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Detail View
  if (currentView === 'detail') {
    const selectedAnnouncement = announcements.find(a => a.id === selectedAnnouncementId);
    
    console.log('Detail View - selectedAnnouncementId:', selectedAnnouncementId);
    console.log('Detail View - selectedAnnouncement:', selectedAnnouncement);
    console.log('Detail View - currentView:', currentView);

    if (!selectedAnnouncement) {
      console.error('No announcement found for id:', selectedAnnouncementId);
      return (
        <div className="space-y-4 md:space-y-6">
          <button
            onClick={handleBack}
            className="text-green-600 hover:text-green-700 text-sm font-medium flex items-center space-x-2 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Go Back</span>
          </button>
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-8 text-center">
            <p className="text-red-600">Announcement not found</p>
            <button
              onClick={handleBack}
              className="mt-4 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700"
            >
              Return to List
            </button>
          </div>
        </div>
      );
    }

    // Prepare images array for display
    const displayImages = selectedAnnouncement.imageUrls && selectedAnnouncement.imageUrls.length > 0
      ? selectedAnnouncement.imageUrls
      : selectedAnnouncement.imageUrl
      ? [selectedAnnouncement.imageUrl]
      : [];
    
    console.log('Display images:', displayImages);

    return (
      <>
        {/* Image Modal */}
        {showImageModal && displayImages.length > 0 && (
          <div className="fixed inset-0 bg-black bg-opacity-90 flex items-center justify-center z-50 p-4">
            <div className="relative max-w-5xl max-h-[90vh] w-full">
              <button 
                onClick={() => setShowImageModal(false)}
                className="absolute -top-12 right-0 text-white hover:text-gray-300 text-2xl z-10 bg-black bg-opacity-50 rounded-full p-2"
              >
                <X className="w-6 h-6" />
              </button>
              
              <div className="relative">
                <img
                  src={displayImages[selectedImageIndex] || displayImages[0]}
                  alt={`${selectedAnnouncement.title} - Image ${selectedImageIndex + 1}`}
                  className="max-w-full max-h-[80vh] object-contain rounded-lg mx-auto"
                />
                
                {/* Navigation Buttons */}
                {displayImages.length > 1 && (
                  <>
                    <button
                      onClick={() => setSelectedImageIndex(prev => 
                        prev === 0 ? displayImages.length - 1 : prev - 1
                      )}
                      className="absolute left-4 top-1/2 -translate-y-1/2 bg-black bg-opacity-50 hover:bg-opacity-70 text-white rounded-full p-3"
                    >
                      <ArrowLeft className="w-6 h-6" />
                    </button>
                    <button
                      onClick={() => setSelectedImageIndex(prev => 
                        prev === displayImages.length - 1 ? 0 : prev + 1
                      )}
                      className="absolute right-4 top-1/2 -translate-y-1/2 bg-black bg-opacity-50 hover:bg-opacity-70 text-white rounded-full p-3"
                    >
                      <ArrowLeft className="w-6 h-6 rotate-180" />
                    </button>
                  </>
                )}
              </div>

              {/* Image Counter & Thumbnails */}
              {displayImages.length > 0 && (
                <div className="mt-4 text-center">
                  <p className="text-white text-sm mb-3">
                    Image {selectedImageIndex + 1} of {displayImages.length}
                  </p>
                  {displayImages.length > 1 && (
                    <div className="flex justify-center gap-2 overflow-x-auto pb-2">
                      {displayImages.map((url, index) => (
                        <button
                          key={index}
                          onClick={() => setSelectedImageIndex(index)}
                          className={`flex-shrink-0 w-16 h-16 rounded-lg overflow-hidden border-2 transition-all ${
                            selectedImageIndex === index 
                              ? 'border-green-500 ring-2 ring-green-300' 
                              : 'border-white border-opacity-50 hover:border-opacity-100'
                          }`}
                        >
                          <img
                            src={url}
                            alt={`Thumbnail ${index + 1}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        <div className="space-y-6">
          {/* Header */}
          <div className="bg-white rounded-2xl shadow-lg border border-gray-100 p-4 sm:p-6 lg:p-8">
            <div className="flex items-center space-x-3 sm:space-x-4 mb-3 sm:mb-4">
              <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
                <Bell className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold text-gray-800">Announcement Details</h1>
                <p className="text-sm sm:text-base text-gray-600">View complete announcement information</p>
              </div>
            </div>
            <div className="h-1 bg-gradient-to-r from-green-500 via-orange-500 to-green-500 rounded-full"></div>
          </div>

          {/* Message Content */}
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 p-4 md:p-6 lg:p-8">
            {/* Message Header */}
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between space-y-4 lg:space-y-0 mb-6 md:mb-8">
              <div className="flex items-start space-x-3">
                <button
                  onClick={handleBack}
                  className="w-8 h-8 sm:w-9 sm:h-9 bg-gradient-to-br from-green-500 to-green-600 rounded-lg flex items-center justify-center hover:from-green-600 hover:to-green-700 transition-all flex-shrink-0"
                >
                  <ArrowLeft className="w-4 h-4 sm:w-5 sm:h-5 text-white" />
                </button>
                <div>
                  <h2 className="text-xl md:text-2xl font-bold text-gray-900 mb-1">{selectedAnnouncement.title}</h2>
                </div>
              </div>

              <div className="flex items-center space-x-2 text-sm text-gray-500 bg-gray-50 px-3 py-2 rounded-lg">
                <Calendar className="w-4 h-4" />
                <span>Published on</span>
                <span className="font-medium">{selectedAnnouncement.publishedDate}</span>
              </div>
            </div>

            {/* Details Section */}
            <div className="mb-6 md:mb-8">
              <div className="flex items-center space-x-2 mb-4">
                <div className="w-1 h-6 bg-green-500 rounded-full"></div>
                <h3 className="text-lg font-semibold text-gray-800">Details</h3>
              </div>
              <p className="text-gray-600 leading-relaxed text-sm md:text-base whitespace-pre-line">
                {selectedAnnouncement.content}
              </p>
            </div>

            {/* Images Section */}
            {displayImages.length > 0 && (
              <div>
                <div className="flex items-center space-x-2 mb-4">
                  <div className="w-1 h-6 bg-green-500 rounded-full"></div>
                  <h3 className="text-lg font-semibold text-gray-800">
                    Attached Images ({displayImages.length})
                  </h3>
                </div>
                
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {displayImages.map((url, index) => (
                    <div 
                      key={index}
                      onClick={() => {
                        setSelectedImageIndex(index);
                        setShowImageModal(true);
                      }}
                      className="relative group cursor-pointer overflow-hidden rounded-lg border border-gray-200 hover:border-green-500 transition-all"
                    >
                      <img
                        src={url}
                        alt={`${selectedAnnouncement.title} - Image ${index + 1}`}
                        className="w-full h-48 object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                      <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all flex items-center justify-center">
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity bg-white rounded-full p-2">
                          <Eye className="w-5 h-5 text-gray-700" />
                        </div>
                      </div>
                      <div className="absolute bottom-2 left-2 bg-black bg-opacity-70 text-white text-xs px-2 py-1 rounded">
                        Image {index + 1}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-gray-500 mt-3 text-center">Click on any image to view in full size</p>
              </div>
            )}
          </div>
        </div>
      </>
    );
  }

  return null;
};

export default AnnouncementList;