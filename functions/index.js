`  // Import required Firebase Functions modules
  const { onCall, HttpsError } = require('firebase-functions/v2/https');
  const { logger } = require('firebase-functions/v2');
  const { beforeUserSignedIn } = require('firebase-functions/v2/identity');

  // Import Firebase Admin SDK
  const admin = require('firebase-admin');

  // Initialize Firebase Admin (only once)
  admin.initializeApp();

  /**
   * Cloud Function to change user password
   * Only super admins can call this function
   * 
   * @param {Object} data - Contains userId and newPassword
   * @param {Object} context - Contains authentication info
   * @returns {Object} Success message or throws error
   */
  exports.changeUserPassword = onCall(async (request) => {
    // Check if request is made by authenticated user
    if (!request.auth) {
      logger.error('Unauthenticated request to changeUserPassword');
      throw new HttpsError(
        'unauthenticated',
        'User must be authenticated to change passwords'
      );
    }

    // Get caller's UID
    const callerUid = request.auth.uid;
    logger.info('Password change requested by:', callerUid);

    try {
      // Verify caller is super admin
      const callerDoc = await admin
        .firestore()
        .collection('admins')
        .doc(callerUid)
        .get();
      
      if (!callerDoc.exists) {
        logger.warn('Caller not found in admins collection:', callerUid);
        throw new HttpsError(
          'permission-denied',
          'User not found in admin database'
        );
      }

      const callerData = callerDoc.data();
      
      if (callerData.role !== 'super_admin') {
        logger.warn('Non-super-admin attempted password change:', callerUid);
        throw new HttpsError(
          'permission-denied',
          'Only super admins can change passwords'
        );
      }

      // Extract data from request
      const { userId, newPassword } = request.data;

      // Validate input
      if (!userId || !newPassword) {
        throw new HttpsError(
          'invalid-argument',
          'User ID and new password are required'
        );
      }

      if (typeof newPassword !== 'string' || newPassword.length < 6) {
        throw new HttpsError(
          'invalid-argument',
          'Password must be at least 6 characters long'
        );
      }

      logger.info('Attempting to change password for user:', userId);

      // Update password in Firebase Authentication
      await admin.auth().updateUser(userId, {
        password: newPassword
      });

      logger.info('Successfully updated password in Firebase Auth for:', userId);

      // Optionally update password in Firestore for display purposes
      // Note: This is just for reference, the actual auth password is in Firebase Auth
      await admin
        .firestore()
        .collection('admins')
        .doc(userId)
        .update({
          password: newPassword,
          passwordLastChanged: admin.firestore.FieldValue.serverTimestamp(),
          passwordChangedBy: callerUid
        });

      logger.info('Successfully updated password in Firestore for:', userId);

      // Get target admin info for logging
      const targetAdminDoc = await admin
        .firestore()
        .collection('admins')
        .doc(userId)
        .get();
      
      const targetAdminData = targetAdminDoc.data() || {};

      // Log the activity
      await admin.firestore().collection('activityLogs').add({
        userId: callerUid,
        userName: `${callerData.firstName || ''} ${callerData.lastName || ''}`.trim(),
        email: callerData.email || '',
        role: callerData.role || 'super_admin',
        action: 'Changed password',
        details: {
          targetUserId: userId,
          targetUserName: `${targetAdminData.firstName || ''} ${targetAdminData.lastName || ''}`.trim(),
          targetUserEmail: targetAdminData.email || ''
        },
        timestamp: admin.firestore.FieldValue.serverTimestamp(),
        status: 'success'
      });

      logger.info('Activity logged successfully');

      return { 
        success: true, 
        message: 'Password updated successfully'
      };

    } catch (error) {
      logger.error('Error in changeUserPassword:', error);

      // Log failed attempt
      try {
        await admin.firestore().collection('activityLogs').add({
          userId: callerUid,
          action: 'Failed password change attempt',
          details: {
            targetUserId: request.data?.userId || 'unknown',
            error: error.message
          },
          timestamp: admin.firestore.FieldValue.serverTimestamp(),
          status: 'failed'
        });
      } catch (logError) {
        logger.error('Failed to log error:', logError);
      }

      // Re-throw HttpsError or create new one
      if (error instanceof HttpsError) {
        throw error;
      }

      throw new HttpsError(
        'internal',
        'Failed to update password: ' + error.message
      );
    }
  });

  /**
   * Cloud Function triggered before user signs in
   * Updates emailVerified status in Firestore when user verifies their email
   * This ensures the Firestore document stays in sync with Firebase Auth
   */
  exports.syncEmailVerification = beforeUserSignedIn(async (event) => {
    const user = event.data;
    
    // Only proceed if user has verified their email
    if (!user.emailVerified) {
      logger.info('User email not verified yet:', user.uid);
      return;
    }

    try {
      const userDocRef = admin.firestore().collection('admins').doc(user.uid);
      const userDoc = await userDocRef.get();

      if (!userDoc.exists) {
        logger.warn('User document not found in Firestore:', user.uid);
        return;
      }

      const userData = userDoc.data();
      
      // Only update if emailVerified is currently false
      if (!userData.emailVerified) {
        await userDocRef.update({
          emailVerified: true,
          emailVerifiedAt: admin.firestore.FieldValue.serverTimestamp()
        });
        
        logger.info('✅ Email verification status synced for user:', user.uid);
        
        // Log the verification activity
        await admin.firestore().collection('activityLogs').add({
          userId: user.uid,
          userName: userData.fullName || `${userData.firstName || ''} ${userData.lastName || ''}`.trim(),
          email: userData.email || user.email,
          role: userData.role || 'admin',
          action: 'Email verified',
          details: {
            verifiedAt: new Date().toISOString()
          },
          timestamp: admin.firestore.FieldValue.serverTimestamp(),
          status: 'success'
        });
      }
    } catch (error) {
      logger.error('Error syncing email verification:', error);
      // Don't block sign-in if this fails
    }
  });
`