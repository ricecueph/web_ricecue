import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, CheckCircle, XCircle, AlertCircle, X, ArrowLeft, ArrowRight } from 'lucide-react';
import { createUserWithEmailAndPassword, signOut, sendEmailVerification } from 'firebase/auth';
import { doc, setDoc, getDoc, Timestamp } from 'firebase/firestore';
import { auth, db } from '../firebaseauth/myfirebase';

interface RegisterProps {
  onBack: () => void;
}

interface Toast {
  id: number;
  type: 'success' | 'error' | 'info';
  message: string;
}

const Register: React.FC<RegisterProps> = ({ onBack }) => {
  const [currentStep, setCurrentStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    middleInitial: '',
    suffix: '',
    mobileNumber: '',
    sex: '',
    birthDay: '',
    birthMonth: '',
    birthYear: '',
    street: '',
    barangay: '',
    municipality: '',
    province: '',
    email: '',
    password: '',
    confirmPassword: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const showToast = (type: 'success' | 'error' | 'info', message: string) => {
    const id = Date.now();
    setToasts(prev => [...prev, { id, type, message }]);
    
    setTimeout(() => {
      setToasts(prev => prev.filter(toast => toast.id !== id));
    }, 5000);
  };

  const removeToast = (id: number) => {
    setToasts(prev => prev.filter(toast => toast.id !== id));
  };

  const calculateAge = (day: number, month: number, year: number): number => {
    const today = new Date();
    const birthDate = new Date(year, month - 1, day);
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    
    return age;
  };
  
  useEffect(() => {
    const handleScroll = () => {
      if (window.innerWidth < 768) {
        setScrolled(window.scrollY > 20);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const validateStep1 = (): boolean => {
    if (!formData.firstName.trim()) {
      showToast('error', 'First name is required');
      return false;
    }
    if (!formData.lastName.trim()) {
      showToast('error', 'Last name is required');
      return false;
    }
    if (!formData.mobileNumber || formData.mobileNumber.length !== 11) {
      showToast('error', 'Please enter a valid 11-digit mobile number');
      return false;
    }
    if (!formData.sex) {
      showToast('error', 'Please select your sex');
      return false;
    }
    const day = parseInt(formData.birthDay);
    const month = parseInt(formData.birthMonth);
    const year = parseInt(formData.birthYear);
    if (!day || !month || !year || day < 1 || day > 31 || month < 1 || month > 12) {
      showToast('error', 'Please enter a valid birth date');
      return false;
    }
    if (!formData.barangay.trim()) {
      showToast('error', 'Barangay is required');
      return false;
    }
    if (!formData.municipality.trim()) {
      showToast('error', 'Municipality is required');
      return false;
    }
    if (!formData.province.trim()) {
      showToast('error', 'Province is required');
      return false;
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    if (!formData.email.trim()) {
      showToast('error', 'Email is required');
      return false;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email)) {
      showToast('error', 'Please enter a valid email address');
      return false;
    }
    if (!formData.password) {
      showToast('error', 'Password is required');
      return false;
    }
    if (formData.password.length < 6) {
      showToast('error', 'Password should be at least 6 characters');
      return false;
    }
    if (formData.password !== formData.confirmPassword) {
      showToast('error', 'Passwords do not match');
      return false;
    }
    if (!termsAccepted) {
      showToast('error', 'Please accept the terms and conditions');
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (currentStep === 1) {
      if (validateStep1()) {
        setCurrentStep(2);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  const handlePrevious = () => {
    if (currentStep === 2) {
      setCurrentStep(1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!validateStep2()) {
      return;
    }
    
    const day = parseInt(formData.birthDay);
    const month = parseInt(formData.birthMonth);
    const year = parseInt(formData.birthYear);
    
    setLoading(true);
    
    try {
      const userCredential = await createUserWithEmailAndPassword(auth, formData.email, formData.password);
      const user = userCredential.user;

      // Send email verification
      console.log('Attempting to send verification email to:', formData.email);
      console.log('Current user:', user);
      console.log('User email verified status:', user.emailVerified);
      
      try {
        // Try without actionCodeSettings first
        await sendEmailVerification(user);
        console.log('✅ Verification email sent successfully to:', formData.email);
        showToast('success', 'Verification email sent! Check your inbox (and spam folder).');
      } catch (emailError: any) {
        console.error('❌ Error sending verification email:', emailError);
        console.error('Error code:', emailError?.code);
        console.error('Error message:', emailError?.message);
        console.error('Full error object:', JSON.stringify(emailError, null, 2));
        
        // Show detailed error to user
        const errorCode = emailError?.code || 'no-code';
        showToast('error', `Failed to send verification email. Error: ${errorCode}. Check console for details.`);
      }

      const age = calculateAge(day, month, year);
      const fullName = `${formData.firstName} ${formData.middleInitial} ${formData.lastName} ${formData.suffix}`.replace(/\s+/g, ' ').trim();
      const addressParts = [formData.street, formData.barangay, formData.municipality, formData.province].filter(part => part.trim());
      const fullAddress = addressParts.join(', ');

      console.log('📝 Attempting to write user data to Firestore...');
      console.log('User UID:', user.uid);
      console.log('Database instance:', db ? 'Available' : 'NOT AVAILABLE');
      
      const userData = {
        accountStatus: "Pending",
        status: "Pending",
        age: age,
        barangay: formData.barangay,
        birthDay: day,
        birthMonth: month,
        birthYear: year,
        firstName: formData.firstName,
        fullAddress: fullAddress,
        fullName: fullName,
        isRegistrationComplete: true,
        lastName: formData.lastName,
        middleInitial: formData.middleInitial,
        mobileNumber: parseInt(formData.mobileNumber),
        municipality: formData.municipality,
        province: formData.province,
        registrationCompletedDate: Timestamp.now(),
        sex: formData.sex,
        street: formData.street,
        suffix: formData.suffix,
        termsAccepted: termsAccepted,
        email: formData.email,
        role: 'admin',
        emailVerified: false,
        createdAt: Timestamp.now()
      };

      console.log('User data to be saved:', userData);

      try {
        await setDoc(doc(db, "admins", user.uid), userData);
        console.log('✅ User data successfully written to Firestore!');
        console.log('Document path: admins/' + user.uid);
        
        // Verify the write by reading it back
        const verifyDoc = await getDoc(doc(db, "admins", user.uid));
        if (verifyDoc.exists()) {
          console.log('✅ VERIFIED: Document exists in Firestore');
          console.log('Verified data:', verifyDoc.data());
        } else {
          console.error('❌ WARNING: Document was written but cannot be read back!');
          throw new Error('Data verification failed');
        }
      } catch (firestoreError: any) {
        console.error('❌ CRITICAL: Failed to write to Firestore!');
        console.error('Firestore error code:', firestoreError?.code);
        console.error('Firestore error message:', firestoreError?.message);
        console.error('Full Firestore error:', firestoreError);
        
        // Delete the auth user since Firestore write failed
        try {
          await user.delete();
          console.log('Deleted auth user due to Firestore failure');
        } catch (deleteError) {
          console.error('Failed to delete auth user:', deleteError);
        }
        
        throw new Error('Failed to save user profile. Please try again or contact support.');
      }
      
      await signOut(auth);
      console.log('✅ User signed out successfully');

      showToast('success', 'Registration successful! Please verify your email, then wait for Super Admin approval before logging in.');
      
      // Reset form data
      setFormData({
        firstName: '',
        lastName: '',
        middleInitial: '',
        suffix: '',
        mobileNumber: '',
        sex: '',
        birthDay: '',
        birthMonth: '',
        birthYear: '',
        street: '',
        barangay: '',
        municipality: '',
        province: '',
        email: '',
        password: '',
        confirmPassword: ''
      });
      setCurrentStep(1);
      setTermsAccepted(false);
      
      // Redirect immediately to login page
      onBack();

    } catch (error: any) {
      let message = 'Registration failed. Please try again';
      
      switch (error.code) {
        case 'auth/email-already-in-use':
          message = 'This email is already registered. Please use a different email';
          break;
        case 'auth/invalid-email':
          message = 'Please enter a valid email address';
          break;
        case 'auth/weak-password':
          message = 'Password should be at least 6 characters';
          break;
        case 'auth/network-request-failed':
          message = 'Network error. Please check your connection';
          break;
        default:
          message = error.message || 'Registration failed. Please try again';
          break;
      }
      
      showToast('error', message);
      console.error("Error registering admin:", error);
    } finally {
      setLoading(false);
    }
  };

  const currentYear = new Date().getFullYear();
  const yearOptions = [];
  for (let i = currentYear - 18; i >= currentYear - 100; i--) {
    yearOptions.push(i);
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-green-700 to-lime-600 overflow-x-hidden">
      {/* Toast Container */}
      <div className="fixed top-4 right-4 left-4 sm:left-auto sm:right-4 z-[9999] flex flex-col gap-2 max-w-md">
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

      {/* Terms and Conditions Modal */}
      {showTermsModal && (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/50">
          <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col">
            <div className="flex items-center justify-between p-6 border-b border-gray-200">
              <h3 className="text-xl sm:text-2xl font-bold text-gray-800">Terms and Conditions</h3>
              <button
                onClick={() => setShowTermsModal(false)}
                className="text-gray-400 hover:text-gray-600 transition-colors"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="overflow-y-auto p-6 space-y-6 text-sm sm:text-base text-gray-700">
              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">Acceptance of Terms</h4>
                <p className="leading-relaxed">
                  By using RiceCue, you signify that you have read, understood, and agreed to comply with these Terms and Conditions. If you do not agree with any part of this agreement, you must refrain from using the application.
                </p>
              </section>

              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">Description of Service</h4>
                <p className="leading-relaxed mb-3">
                  RiceCue provides a technological platform intended to support agricultural productivity and disease management among farmers. Its main features include:
                </p>
                <ul className="list-disc list-inside space-y-2 ml-4">
                  <li>Detection of rice leaf diseases through image processing</li>
                  <li>Provision of appropriate treatment recommendations</li>
                  <li>Geo-mapping and data visualization of disease occurrences</li>
                  <li>A web-based administrative dashboard for monitoring user and scan data</li>
                </ul>
                <p className="leading-relaxed mt-3">
                  RiceCue serves as a decision-support tool and should not replace professional agricultural advice or expert diagnosis.
                </p>
              </section>

              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">Data Collection and Usage</h4>
                <p className="leading-relaxed mb-3">
                  RiceCue collects and processes limited user data to provide accurate service and enhance system performance. This includes:
                </p>
                <ul className="list-disc list-inside space-y-2 ml-4">
                  <li><strong>Personal Data:</strong> Farmer ID, name, mobile number, and land information</li>
                  <li><strong>Image Data:</strong> Uploaded rice leaf images for disease analysis</li>
                  <li><strong>Location Data:</strong> Geo-tagging to map and track disease spread</li>
                  <li><strong>Usage Data:</strong> App activity logs for system improvement</li>
                </ul>
                <p className="leading-relaxed mt-3">
                  All data are used strictly for agricultural support, research, and academic purposes under the Philippine Data Privacy Act of 2012 (R.A. 10173). RiceCue does not sell or share personal information with third parties for commercial use.
                </p>
              </section>

              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">User Rights</h4>
                <p className="leading-relaxed mb-3">
                  In compliance with the Data Privacy Act of 2012, users have the right to:
                </p>
                <ul className="list-disc list-inside space-y-2 ml-4">
                  <li>Be informed of how their data are used</li>
                  <li>Access and request correction of their personal information</li>
                  <li>Withdraw consent and request data deletion</li>
                  <li>File complaints regarding data misuse or breach</li>
                </ul>
                <p className="leading-relaxed mt-3">
                  Requests may be made through the contact information provided below.
                </p>
              </section>

              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">Intellectual Property</h4>
                <p className="leading-relaxed">
                  All software components, designs, content, and trademarks associated with RiceCue are the intellectual property of the RiceCue Development Team and Tayabas City Agriculture Office. Unauthorized reproduction, modification, or distribution is strictly prohibited.
                </p>
              </section>

              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">Limitation of Liability</h4>
                <p className="leading-relaxed mb-3">
                  RiceCue strives for accuracy but is provided on an "as-is" basis. The developers and affiliated institutions are not liable for:
                </p>
                <ul className="list-disc list-inside space-y-2 ml-4">
                  <li>Errors or inaccuracies in disease detection results</li>
                  <li>Crop losses or damages resulting from reliance on app recommendations</li>
                  <li>System interruptions, delays, or data loss</li>
                </ul>
                <p className="leading-relaxed mt-3">
                  Users are encouraged to consult agricultural experts to verify results.
                </p>
              </section>

              <section>
                <h4 className="text-lg font-bold text-gray-800 mb-3">Contact Information</h4>
                <p className="leading-relaxed">
                  For inquiries, feedback, or data privacy concerns, please contact:
                </p>
                <div className="mt-3 space-y-1">
                  <p>Email: <a href="mailto:ricecueph@gmail.com" className="text-[#FDA800] hover:underline">ricecueph@gmail.com</a></p>
                  <p>Southern Luzon State University – Lucban</p>
                  <p>Tayabas City Agriculture Office</p>
                </div>
              </section>
            </div>

            <div className="flex gap-3 p-6 border-t border-gray-200">
              <button
                onClick={() => setShowTermsModal(false)}
                className="flex-1 px-6 py-3 rounded-xl bg-gray-200 hover:bg-gray-300 text-gray-700 font-semibold transition-colors"
              >
                Close
              </button>
              <button
                onClick={() => {
                  setTermsAccepted(true);
                  setShowTermsModal(false);
                  showToast('success', 'Terms and conditions accepted');
                }}
                className="flex-1 px-6 py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] text-white font-semibold transition-colors"
              >
                I Accept
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 min-h-screen">
        {/* Left Panel */}
        <div className="bg-white flex justify-center items-center py-6 px-4 sm:py-8 sm:px-6 lg:p-10 lg:sticky lg:top-0 lg:h-screen z-10">
          <div className="flex flex-row lg:flex-col items-center gap-3 sm:gap-4 lg:gap-0">
            <img
              src="/cao.png"
              alt="CAO Logo"
              className="object-contain w-16 h-16 sm:w-20 sm:h-20 md:w-24 md:h-24 lg:w-60 lg:h-60 lg:mb-4 flex-shrink-0"
            />
            <div className="flex flex-col items-start lg:items-center">
              <h1 className="font-extrabold text-[#fda800] mb-1 lg:mb-2 tracking-tight text-left lg:text-center text-xl sm:text-2xl md:text-3xl lg:text-5xl">
                FITS Tayabas
              </h1>
              <p className="text-gray-600 text-left lg:text-center leading-relaxed text-[10px] sm:text-xs md:text-sm lg:text-lg max-w-[200px] sm:max-w-xs lg:max-w-md">
                City Agriculture Office
              </p>
            </div>
          </div>
        </div>

        {/* Right Panel */}
        <div className="relative flex items-center justify-center p-4 sm:p-6 lg:p-8 bg-gradient-to-br from-green-700 to-lime-600">
          <div className="z-10 w-full max-w-2xl bg-white/90 backdrop-blur-md rounded-2xl shadow-2xl p-6 sm:p-8 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-center mb-4 sm:mb-6">
              <img
                src="/ricecue_logo.png"
                alt="RiceCue Logo"
                className="w-12 h-12 sm:w-16 sm:h-16 object-contain rounded-lg"
              />
            </div>

            <h2 className="text-2xl sm:text-3xl font-bold text-center text-gray-800 mb-2">Admin Registration</h2>
            
            {/* Step Indicator */}
            <div className="flex items-center justify-center mb-6">
              <div className="flex items-center gap-2">
                <div className={`flex items-center justify-center w-8 h-8 rounded-full font-semibold text-sm ${
                  currentStep === 1 ? 'bg-[#FDA800] text-white' : 'bg-green-100 text-green-700'
                }`}>
                  1
                </div>
                <div className={`h-1 w-12 sm:w-20 ${currentStep === 2 ? 'bg-[#FDA800]' : 'bg-gray-300'}`}></div>
                <div className={`flex items-center justify-center w-8 h-8 rounded-full font-semibold text-sm ${
                  currentStep === 2 ? 'bg-[#FDA800] text-white' : 'bg-gray-300 text-gray-600'
                }`}>
                  2
                </div>
              </div>
            </div>

            <p className="text-center text-sm text-gray-600 mb-4">
              {currentStep === 1 ? 'Step 1: Personal Information' : 'Step 2: Account Credentials'}
            </p>

            {currentStep === 1 && (
              <div className="mb-4 p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs sm:text-sm">
                <p className="text-blue-800">
                  <strong>Note:</strong> After registration, verify your email and wait for Super Admin approval.
                </p>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3 sm:space-y-4">
              {/* Step 1: Personal Information */}
              {currentStep === 1 && (
                <>
                  {/* Name Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                        First Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.firstName}
                        onChange={(e) => handleInputChange('firstName', e.target.value)}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      />
                    </div>
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                        Last Name <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.lastName}
                        onChange={(e) => handleInputChange('lastName', e.target.value)}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">Middle Initial</label>
                      <input
                        type="text"
                        value={formData.middleInitial}
                        onChange={(e) => handleInputChange('middleInitial', e.target.value.toUpperCase())}
                        maxLength={1}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      />
                    </div>
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">Suffix</label>
                      <select
                        value={formData.suffix}
                        onChange={(e) => handleInputChange('suffix', e.target.value)}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      >
                        <option value="">Select Suffix</option>
                        <option value="Jr.">Jr.</option>
                        <option value="Sr.">Sr.</option>
                        <option value="II">II</option>
                        <option value="III">III</option>
                        <option value="IV">IV</option>
                        <option value="V">V</option>
                      </select>
                    </div>
                  </div>

                  {/* Contact and Gender */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                        Mobile Number <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="tel"
                        value={formData.mobileNumber}
                        onChange={(e) => {
                          const value = e.target.value.replace(/\D/g, '').slice(0, 11);
                          handleInputChange('mobileNumber', value);
                        }}
                        inputMode="numeric"
                        maxLength={11}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      />
                    </div>
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                        Sex <span className="text-red-500">*</span>
                      </label>
                      <select
                        value={formData.sex}
                        onChange={(e) => handleInputChange('sex', e.target.value)}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      >
                        <option value="">Select Sex</option>
                        <option value="Male">Male</option>
                        <option value="Female">Female</option>
                        <option value="I prefer not to say">I prefer not to say</option>
                      </select>
                    </div>
                  </div>

                  {/* Birth Date */}
                  <div>
                    <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                      Birth Date <span className="text-red-500">*</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={formData.birthMonth}
                        onChange={(e) => handleInputChange('birthMonth', e.target.value)}
                        className="px-2 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-xs sm:text-base"
                        disabled={loading}
                      >
                        <option value="">Month</option>
                        {Array.from({ length: 12 }, (_, i) => (
                          <option key={i + 1} value={i + 1}>
                            {new Date(0, i).toLocaleString('default', { month: 'long' })}
                          </option>
                        ))}
                      </select>
                      <select
                        value={formData.birthDay}
                        onChange={(e) => handleInputChange('birthDay', e.target.value)}
                        className="px-2 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-xs sm:text-base"
                        disabled={loading}
                      >
                        <option value="">Day</option>
                        {Array.from({ length: 31 }, (_, i) => (
                          <option key={i + 1} value={i + 1}>{i + 1}</option>
                        ))}
                      </select>
                      <select
                        value={formData.birthYear}
                        onChange={(e) => handleInputChange('birthYear', e.target.value)}
                        className="px-2 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-xs sm:text-base"
                        disabled={loading}
                      >
                        <option value="">Year</option>
                        {yearOptions.map(year => (
                          <option key={year} value={year}>{year}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Address Fields */}
                  <div>
                    <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                      Street Address
                    </label>
                    <input
                      type="text"
                      value={formData.street}
                      onChange={(e) => handleInputChange('street', e.target.value)}
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                      disabled={loading}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                        Barangay <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.barangay}
                        onChange={(e) => handleInputChange('barangay', e.target.value)}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                        disabled={loading}
                      />
                    </div>
                    <div>
                      <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                        Municipality <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={formData.municipality}
                        onChange={(e) => handleInputChange('municipality', e.target.value)}
                        className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:outline-none focus:ring-4 focus:ring-lime-300 text-sm sm:text-base"
                        disabled={loading}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                      Province <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={formData.province}
                      onChange={(e) => handleInputChange('province', e.target.value)}
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                      disabled={loading}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleNext}
                    disabled={loading}
                    className="w-full py-2.5 sm:py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] disabled:bg-gray-400 text-white font-bold text-base sm:text-lg shadow-md hover:shadow-xl transition-transform duration-200 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    Next
                    <ArrowRight className="w-5 h-5" />
                  </button>
                </>
              )}

              {/* Step 2: Account Credentials */}
              {currentStep === 2 && (
                <>
                  <div>
                    <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                      Email <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="email"
                      value={formData.email}
                      onChange={(e) => handleInputChange('email', e.target.value)}
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                      disabled={loading}
                    />
                  </div>

                  <div className="relative">
                    <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                      Password <span className="text-red-500">*</span>
                    </label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={formData.password}
                      onChange={(e) => handleInputChange('password', e.target.value)}
                      autoComplete="new-password"
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 pr-10 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-8 sm:top-9 text-gray-400 hover:text-gray-600"
                      disabled={loading}
                    >
                      {showPassword ? <EyeOff size={18} className="sm:w-5 sm:h-5" /> : <Eye size={18} className="sm:w-5 sm:h-5" />}
                    </button>
                  </div>

                  <div className="relative">
                    <label className="block text-gray-700 font-medium mb-1 text-xs sm:text-sm">
                      Confirm Password <span className="text-red-500">*</span>
                    </label>
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={formData.confirmPassword}
                      onChange={(e) => handleInputChange('confirmPassword', e.target.value)}
                      autoComplete="new-password"
                      className="w-full px-3 sm:px-4 py-2 sm:py-3 pr-10 rounded-xl bg-gray-50 border border-gray-300 focus:ring-4 focus:ring-lime-300 focus:outline-none text-sm sm:text-base"
                      disabled={loading}
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3 top-8 sm:top-9 text-gray-400 hover:text-gray-600"
                      disabled={loading}
                    >
                      {showConfirmPassword ? <EyeOff size={18} className="sm:w-5 sm:h-5" /> : <Eye size={18} className="sm:w-5 sm:h-5" />}
                    </button>
                  </div>

                  {/* Terms and Conditions */}
                  <div className="flex items-start space-x-2">
                    <input
                      type="checkbox"
                      id="terms"
                      checked={termsAccepted}
                      onChange={(e) => setTermsAccepted(e.target.checked)}
                      className="mt-1 w-4 h-4 text-lime-600 bg-gray-100 border-gray-300 rounded focus:ring-lime-500"
                      disabled={loading}
                    />
                    <label htmlFor="terms" className="text-xs sm:text-sm text-gray-700">
                      I accept the{' '}
                      <button
                        type="button"
                        onClick={() => setShowTermsModal(true)}
                        className="text-[#FDA800] hover:text-[#e69500] font-semibold underline"
                        disabled={loading}
                      >
                        terms and conditions
                      </button>{' '}
                      <span className="text-red-500">*</span>
                    </label>
                  </div>

                  {/* Navigation Buttons */}
                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={handlePrevious}
                      disabled={loading}
                      className="flex-1 py-2.5 sm:py-3 rounded-xl bg-gray-200 hover:bg-gray-300 disabled:bg-gray-400 text-gray-700 font-bold text-base sm:text-lg shadow-md hover:shadow-xl transition-transform duration-200 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                    >
                      <ArrowLeft className="w-5 h-5" />
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 py-2.5 sm:py-3 rounded-xl bg-[#FDA800] hover:bg-[#e69500] disabled:bg-gray-400 text-white font-bold text-base sm:text-lg shadow-md hover:shadow-xl transition-transform duration-200 disabled:cursor-not-allowed"
                    >
                      {loading ? (
                        <span className="flex items-center justify-center gap-2">
                          <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                          </svg>
                          Registering...
                        </span>
                      ) : (
                        'Register Admin'
                      )}
                    </button>
                  </div>
                </>
              )}

              <div className="text-center mt-3 sm:mt-4">
                <p className="text-xs sm:text-sm text-gray-700">
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={onBack}
                    className="text-[#FDA800] hover:text-[#e69500] font-semibold underline"
                    disabled={loading}
                  >
                    Sign in here
                  </button>
                </p>
              </div>
            </form>
          </div>
        </div>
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
    </div>
  );
};

export default Register;