"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyOtp = exports.sendOtp = void 0;
const https_1 = require("firebase-functions/v2/https");
const admin = __importStar(require("firebase-admin"));
const nodemailer = __importStar(require("nodemailer"));
const params_1 = require("firebase-functions/params");
admin.initializeApp();
const db = admin.firestore();
const emailUser = (0, params_1.defineString)("EMAIL_USER");
const emailPass = (0, params_1.defineString)("EMAIL_PASS");
exports.sendOtp = (0, https_1.onCall)(async (request) => {
    if (!emailUser.value() || !emailPass.value()) {
        console.error("Email secrets not set.");
        throw new https_1.HttpsError("internal", "Email service not configured.");
    }
    const transporter = nodemailer.createTransport({
        service: "gmail",
        auth: {
            user: emailUser.value(),
            pass: emailPass.value(),
        },
    });
    const { email } = request.data;
    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const mailOptions = {
        from: emailUser.value(),
        to: email,
        subject: "Email Verification OTP",
        text: `Your OTP for email verification is: ${otp}`,
    };
    try {
        await transporter.sendMail(mailOptions);
        const q = db.collection("admins").where("email", "==", email);
        const querySnapshot = await q.get();
        if (querySnapshot.empty) {
            throw new https_1.HttpsError("not-found", "User not found");
        }
        const userDoc = querySnapshot.docs[0];
        await db.collection("admins").doc(userDoc.id).update({ otp: otp });
        return { success: true };
    }
    catch (error) {
        console.error("Error sending OTP:", error);
        if (error instanceof https_1.HttpsError) {
            throw error;
        }
        throw new https_1.HttpsError("internal", "Failed to send OTP");
    }
});
exports.verifyOtp = (0, https_1.onCall)(async (request) => {
    const { email, otp } = request.data;
    try {
        const q = db.collection("admins").where("email", "==", email);
        const querySnapshot = await q.get();
        if (querySnapshot.empty) {
            throw new https_1.HttpsError("not-found", "User not found");
        }
        const userDoc = querySnapshot.docs[0];
        const storedOtp = userDoc.data().otp;
        if (otp === storedOtp) {
            await db.collection("admins").doc(userDoc.id).update({ accountStatus: "Active", otp: null });
            return { success: true };
        }
        else {
            throw new https_1.HttpsError("invalid-argument", "Invalid OTP");
        }
    }
    catch (error) {
        console.error("Error verifying OTP:", error);
        if (error instanceof https_1.HttpsError) {
            throw error;
        }
        throw new https_1.HttpsError("internal", "Failed to verify OTP");
    }
});
//# sourceMappingURL=sendOtp.js.map