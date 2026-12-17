import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export type DashboardLanguage = "en" | "hi" | "kn";
export const DASHBOARD_LANGUAGES: { value: DashboardLanguage; label: string }[] = [
  { value: "en", label: "English" },
  { value: "hi", label: "हिंदी" },
  { value: "kn", label: "ಕನ್ನಡ" },
];

const LANGUAGE_STORAGE_KEY = "hungry:language";

export function readStoredDashboardLanguage(): DashboardLanguage {
  if (typeof window === "undefined") return "en";
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === "hi" || saved === "kn" ? saved : "en";
  } catch {
    return "en";
  }
}

const hi: Record<string, string> = {
  Language: "भाषा", "Log out": "लॉग आउट", "Sign out": "साइन आउट", "Use another account": "दूसरे खाते का उपयोग करें", "Try again": "फिर से कोशिश करें", Continue: "जारी रखें", "Loading…": "लोड हो रहा है…", "Loading...": "लोड हो रहा है…",
  "CANTEEN DASHBOARD": "कैंटीन डैशबोर्ड", "Canteen Dashboard": "कैंटीन डैशबोर्ड", Menu: "मेन्यू", "Live Orders": "लाइव ऑर्डर", "Change Template": "टेम्पलेट बदलें", "Add item": "आइटम जोड़ें", "Add Item": "आइटम जोड़ें", Save: "सहेजें", Edit: "बदलें", Delete: "हटाएं", Cancel: "रद्द करें", Available: "उपलब्ध", "Sold out": "स्टॉक खत्म", "in stock": "स्टॉक में", Veg: "शाकाहारी", "Non-veg": "मांसाहारी",
  "Save template": "टेम्पलेट सहेजें", "Saving template…": "टेम्पलेट सहेजा जा रहा है…", "Student Home Banner": "छात्र होम बैनर", "Customize the banner students see on this canteen’s Home page.": "इस कैंटीन के होम पेज पर छात्रों को दिखने वाला बैनर बदलें।", "Customize the banner students see on this canteen's Home page.": "इस कैंटीन के होम पेज पर छात्रों को दिखने वाला बैनर बदलें।", "Banner image (JPG, PNG, WebP, or AVIF; max 8 MB)": "बैनर छवि (JPG, PNG, WebP या AVIF; अधिकतम 8 MB)", "Choose canteen banner image": "कैंटीन बैनर तस्वीर चुनें", "Heading (optional)": "शीर्षक (वैकल्पिक)", "Description (optional)": "विवरण (वैकल्पिक)", "Preview · drag image to reposition": "पूर्वावलोकन · तस्वीर को खींचकर जगह बदलें", Preview: "पूर्वावलोकन", Mobile: "मोबाइल", mobile: "मोबाइल", Tablet: "टैबलेट", tablet: "टैबलेट", Laptop: "लैपटॉप", laptop: "लैपटॉप", Zoom: "ज़ूम",
  "Item name": "आइटम का नाम", "Category (e.g. Meals)": "श्रेणी (जैसे भोजन)", "Preparation minutes": "तैयारी का समय (मिनट)", Counter: "काउंटर", "Counter (e.g. Counter 1)": "काउंटर (जैसे काउंटर 1)", Tag: "टैग", "Tag (optional, e.g. Bestseller)": "टैग (वैकल्पिक, जैसे बेस्टसेलर)", Stock: "स्टॉक", "Stock (empty = unlimited)": "स्टॉक (खाली छोड़ें = असीमित)", Description: "विवरण", "Upload Food Image": "खाने की तस्वीर अपलोड करें", "Choose food image file": "खाने की तस्वीर चुनें", "Selected food image preview": "चुनी हुई खाने की तस्वीर का पूर्वावलोकन", "Current food image": "मौजूदा खाने की तस्वीर", "Choose a JPG, PNG, WEBP, or AVIF image (up to 8 MB).": "JPG, PNG, WEBP या AVIF तस्वीर चुनें (अधिकतम 8 MB)।",
  "Available for order": "ऑर्डर के लिए उपलब्ध", "No orders yet. New orders appear here instantly.": "अभी कोई ऑर्डर नहीं है। नए ऑर्डर यहां तुरंत दिखेंगे।", "No orders yet": "अभी कोई ऑर्डर नहीं", "Order ID": "ऑर्डर आईडी", "Pickup code": "पिकअप कोड", "Mark paid & collected": "भुगतान और संग्रहित चिह्नित करें", "Awaiting payment": "भुगतान की प्रतीक्षा", Placed: "ऑर्डर दिया गया", Preparing: "तैयार हो रहा है", "Ready for pickup": "पिकअप के लिए तैयार", Collected: "ले लिया गया", Cancelled: "रद्द",
  HOME: "होम", MENU: "मेन्यू", ORDERS: "ऑर्डर", YOU: "आप", "Your cart": "आपकी टोकरी", "Cart is empty": "टोकरी खाली है", "Add something tasty from the menu.": "मेन्यू से कुछ स्वादिष्ट जोड़ें।", "Order type": "ऑर्डर का प्रकार", Payment: "भुगतान", Coupon: "कूपन", Apply: "लागू करें", Remove: "हटाएं", Subtotal: "उप-योग", "Coupon discount": "कूपन छूट", "Platform fee": "प्लेटफ़ॉर्म शुल्क", Total: "कुल", "Place order": "ऑर्डर करें", "Canteen not accepting orders": "कैंटीन अभी ऑर्डर नहीं ले रही", "Search dishes…": "व्यंजन खोजें…", "Add to cart": "टोकरी में जोड़ें", "No menu yet": "अभी मेन्यू नहीं है", "On the menu": "मेन्यू में", "Today's picks": "आज के खास व्यंजन", "Quick bites": "झटपट नाश्ता", "Skip the queue.": "कतार से बचें।", "Order now ↗": "अभी ऑर्डर करें ↗",
  "Dine-in": "यहीं खाएं", Parcel: "पार्सल", "Pay online (UPI / Card / Netbanking)": "ऑनलाइन भुगतान (UPI / कार्ड / नेटबैंकिंग)", "Pay at counter": "काउंटर पर भुगतान", Paid: "भुगतान हुआ", "Payment failed": "भुगतान विफल", "Refund in progress": "रिफंड जारी है", Refunded: "रिफंड हो गया", "Request a refund": "रिफंड का अनुरोध करें", "Send request": "अनुरोध भेजें", Back: "वापस", "Current canteen": "वर्तमान कैंटीन", "Switch Campus / Canteen": "कैंपस / कैंटीन बदलें", "Where are you eating?": "आप कहां खाएंगे?", "Public canteens": "सार्वजनिक कैंटीन", "Enter another approved code": "दूसरा स्वीकृत कोड दर्ज करें", "Switch canteen": "कैंटीन बदलें", "Show at": "यहां दिखाएं", "Verified HUNGRYZ Canteen": "सत्यापित HUNGRYZ कैंटीन", Close: "बंद करें", Name: "नाम", Email: "ईमेल", Campus: "कैंपस",
  "Order placed. Pay at the counter when you pick it up.": "ऑर्डर हो गया। पिकअप के समय काउंटर पर भुगतान करें।", "Payment confirmed. Your order is with the kitchen.": "भुगतान की पुष्टि हुई। आपका ऑर्डर रसोई में है।", "Online payment isn't available at the moment.": "अभी ऑनलाइन भुगतान उपलब्ध नहीं है।", "Parcel orders are paid at the counter.": "पार्सल ऑर्डर का भुगतान काउंटर पर होगा।", "Coupon applied": "कूपन लागू हुआ", "Enter code": "कोड दर्ज करें", "Checking…": "जांच जारी है…", "Why do you need a refund?": "आपको रिफंड क्यों चाहिए?", "Your orders, tracking and pickup QR codes will show up here.": "आपके ऑर्डर, ट्रैकिंग और पिकअप QR कोड यहां दिखेंगे।", "Your canteen is getting ready": "आपकी कैंटीन तैयार हो रही है", "Order collected": "ऑर्डर ले लिया गया", "Refund requested": "रिफंड का अनुरोध किया गया", "Refund processing": "रिफंड जारी है", "Refund declined": "रिफंड अस्वीकार", "Something went wrong": "कुछ गड़बड़ हुई", "This order was cancelled.": "यह ऑर्डर रद्द कर दिया गया।", "This order is waiting for payment.": "यह ऑर्डर भुगतान की प्रतीक्षा में है।", "Your last payment attempt failed.": "आपका पिछला भुगतान विफल हुआ।", "Your account isn't a customer account": "यह ग्राहक खाता नहीं है", "Enter your campus code": "अपना कैंपस कोड दर्ज करें", "Your canteen is in maintenance mode — customers can't place orders.": "आपकी कैंटीन रखरखाव में है — ग्राहक ऑर्डर नहीं दे सकते।", "Order cancelled. Nothing was charged.": "ऑर्डर रद्द हुआ। कोई शुल्क नहीं लिया गया।", "Refund requested. We've emailed you a confirmation.": "रिफंड का अनुरोध किया गया। पुष्टि ईमेल कर दी गई है।",
};

const kn: Record<string, string> = {
  Language: "ಭಾಷೆ", "Log out": "ಲಾಗ್ ಔಟ್", "Sign out": "ಸೈನ್ ಔಟ್", "Use another account": "ಬೇರೆ ಖಾತೆ ಬಳಸಿ", "Try again": "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ", Continue: "ಮುಂದುವರಿಸಿ", "Loading…": "ಲೋಡ್ ಆಗುತ್ತಿದೆ…", "Loading...": "ಲೋಡ್ ಆಗುತ್ತಿದೆ…",
  "CANTEEN DASHBOARD": "ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", "Canteen Dashboard": "ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", Menu: "ಮೆನು", "Live Orders": "ಲೈವ್ ಆರ್ಡರ್‌ಗಳು", "Change Template": "ಟೆಂಪ್ಲೇಟ್ ಬದಲಿಸಿ", "Add item": "ಐಟಂ ಸೇರಿಸಿ", "Add Item": "ಐಟಂ ಸೇರಿಸಿ", Save: "ಉಳಿಸಿ", Edit: "ತಿದ್ದುಪಡಿ", Delete: "ಅಳಿಸಿ", Cancel: "ರದ್ದುಮಾಡಿ", Available: "ಲಭ್ಯವಿದೆ", "Sold out": "ಸ್ಟಾಕ್ ಖಾಲಿ", "in stock": "ಸ್ಟಾಕ್‌ನಲ್ಲಿದೆ", Veg: "ಸಸ್ಯಾಹಾರಿ", "Non-veg": "ಮಾಂಸಾಹಾರಿ",
  "Save template": "ಟೆಂಪ್ಲೇಟ್ ಉಳಿಸಿ", "Saving template…": "ಟೆಂಪ್ಲೇಟ್ ಉಳಿಸಲಾಗುತ್ತಿದೆ…", "Student Home Banner": "ವಿದ್ಯಾರ್ಥಿ ಹೋಮ್ ಬ್ಯಾನರ್", "Customize the banner students see on this canteen’s Home page.": "ಈ ಕ್ಯಾಂಟೀನ್‌ನ ಹೋಮ್ ಪುಟದಲ್ಲಿ ವಿದ್ಯಾರ್ಥಿಗಳು ನೋಡುವ ಬ್ಯಾನರ್ ಬದಲಿಸಿ.", "Customize the banner students see on this canteen's Home page.": "ಈ ಕ್ಯಾಂಟೀನ್‌ನ ಹೋಮ್ ಪುಟದಲ್ಲಿ ವಿದ್ಯಾರ್ಥಿಗಳು ನೋಡುವ ಬ್ಯಾನರ್ ಬದಲಿಸಿ.", "Banner image (JPG, PNG, WebP, or AVIF; max 8 MB)": "ಬ್ಯಾನರ್ ಚಿತ್ರ (JPG, PNG, WebP ಅಥವಾ AVIF; ಗರಿಷ್ಠ 8 MB)", "Choose canteen banner image": "ಕ್ಯಾಂಟೀನ್ ಬ್ಯಾನರ್ ಚಿತ್ರ ಆರಿಸಿ", "Heading (optional)": "ಶೀರ್ಷಿಕೆ (ಐಚ್ಛಿಕ)", "Description (optional)": "ವಿವರಣೆ (ಐಚ್ಛಿಕ)", "Preview · drag image to reposition": "ಮುನ್ನೋಟ · ಚಿತ್ರವನ್ನು ಎಳೆದು ಸ್ಥಾನ ಬದಲಿಸಿ", Preview: "ಮುನ್ನೋಟ", Mobile: "ಮೊಬೈಲ್", mobile: "ಮೊಬೈಲ್", Tablet: "ಟ್ಯಾಬ್ಲೆಟ್", tablet: "ಟ್ಯಾಬ್ಲೆಟ್", Laptop: "ಲ್ಯಾಪ್‌ಟಾಪ್", laptop: "ಲ್ಯಾಪ್‌ಟಾಪ್", Zoom: "ಝೂಮ್",
  "Item name": "ಐಟಂ ಹೆಸರು", "Price (₹)": "ಬೆಲೆ (₹)", "Category (e.g. Meals)": "ವರ್ಗ (ಉದಾ. ಊಟ)", "Preparation minutes": "ತಯಾರಿ ಸಮಯ (ನಿಮಿಷ)", Counter: "ಕೌಂಟರ್", "Counter (e.g. Counter 1)": "ಕೌಂಟರ್ (ಉದಾ. ಕೌಂಟರ್ 1)", Tag: "ಟ್ಯಾಗ್", "Tag (optional, e.g. Bestseller)": "ಟ್ಯಾಗ್ (ಐಚ್ಛಿಕ, ಉದಾ. ಬೆಸ್ಟ್‌ಸೆಲ್ಲರ್)", Stock: "ಸ್ಟಾಕ್", "Stock (empty = unlimited)": "ಸ್ಟಾಕ್ (ಖಾಲಿ = ಮಿತಿಯಿಲ್ಲ)", Description: "ವಿವರಣೆ", "Upload Food Image": "ಆಹಾರದ ಚಿತ್ರ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ", "Choose food image file": "ಆಹಾರದ ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ", "Selected food image preview": "ಆಯ್ಕೆ ಮಾಡಿದ ಆಹಾರದ ಚಿತ್ರದ ಮುನ್ನೋಟ", "Current food image": "ಪ್ರಸ್ತುತ ಆಹಾರದ ಚಿತ್ರ", "Choose a JPG, PNG, WEBP, or AVIF image (up to 8 MB).": "JPG, PNG, WEBP ಅಥವಾ AVIF ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ (ಗರಿಷ್ಠ 8 MB).", "Available for order": "ಆರ್ಡರ್‌ಗೆ ಲಭ್ಯವಿದೆ",
  "No orders yet. New orders appear here instantly.": "ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ. ಹೊಸ ಆರ್ಡರ್‌ಗಳು ಇಲ್ಲಿ ತಕ್ಷಣ ಕಾಣಿಸುತ್ತವೆ.", "No orders yet": "ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ", "Order ID": "ಆರ್ಡರ್ ಐಡಿ", "Pickup code": "ಪಿಕಪ್ ಕೋಡ್", "Mark paid & collected": "ಪಾವತಿ ಮತ್ತು ಸಂಗ್ರಹ ಗುರುತಿಸಿ", "Awaiting payment": "ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ", Placed: "ಆರ್ಡರ್ ಮಾಡಲಾಗಿದೆ", Preparing: "ತಯಾರಾಗುತ್ತಿದೆ", "Ready for pickup": "ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧ", Collected: "ಪಡೆದುಕೊಳ್ಳಲಾಗಿದೆ", Cancelled: "ರದ್ದಾಗಿದೆ",
  HOME: "ಹೋಮ್", MENU: "ಮೆನು", ORDERS: "ಆರ್ಡರ್‌ಗಳು", YOU: "ನೀವು", "Your cart": "ನಿಮ್ಮ ಕಾರ್ಟ್", "Cart is empty": "ಕಾರ್ಟ್ ಖಾಲಿಯಾಗಿದೆ", "Add something tasty from the menu.": "ಮೆನುವಿನಿಂದ ರುಚಿಯಾದದ್ದನ್ನು ಸೇರಿಸಿ.", "Order type": "ಆರ್ಡರ್ ವಿಧ", Payment: "ಪಾವತಿ", Coupon: "ಕೂಪನ್", Apply: "ಅನ್ವಯಿಸಿ", Remove: "ತೆಗೆದುಹಾಕಿ", Subtotal: "ಉಪಮೊತ್ತ", "Coupon discount": "ಕೂಪನ್ ರಿಯಾಯಿತಿ", "Platform fee": "ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಶುಲ್ಕ", Total: "ಒಟ್ಟು", "Place order": "ಆರ್ಡರ್ ಮಾಡಿ", "Canteen not accepting orders": "ಕ್ಯಾಂಟೀನ್ ಈಗ ಆರ್ಡರ್ ಸ್ವೀಕರಿಸುತ್ತಿಲ್ಲ", "Search dishes…": "ತಿನಿಸುಗಳನ್ನು ಹುಡುಕಿ…", "Add to cart": "ಕಾರ್ಟ್‌ಗೆ ಸೇರಿಸಿ", "No menu yet": "ಇನ್ನೂ ಮೆನು ಇಲ್ಲ", "On the menu": "ಮೆನುವಿನಲ್ಲಿ", "Today's picks": "ಇಂದಿನ ವಿಶೇಷಗಳು", "Quick bites": "ತ್ವರಿತ ತಿಂಡಿಗಳು", "Skip the queue.": "ಸರದಿಯನ್ನು ತಪ್ಪಿಸಿ.", "Order now ↗": "ಈಗ ಆರ್ಡರ್ ಮಾಡಿ ↗",
  "Dine-in": "ಇಲ್ಲೇ ಸೇವಿಸಿ", Parcel: "ಪಾರ್ಸೆಲ್", "Pay online (UPI / Card / Netbanking)": "ಆನ್‌ಲೈನ್ ಪಾವತಿ (UPI / ಕಾರ್ಡ್ / ನೆಟ್‌ಬ್ಯಾಂಕಿಂಗ್)", "Pay at counter": "ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿ", Paid: "ಪಾವತಿಸಲಾಗಿದೆ", "Payment failed": "ಪಾವತಿ ವಿಫಲವಾಗಿದೆ", "Refund in progress": "ಮರುಪಾವತಿ ಪ್ರಗತಿಯಲ್ಲಿದೆ", Refunded: "ಮರುಪಾವತಿಸಲಾಗಿದೆ", "Request a refund": "ಮರುಪಾವತಿ ವಿನಂತಿಸಿ", "Send request": "ವಿನಂತಿ ಕಳುಹಿಸಿ", Back: "ಹಿಂದೆ", "Current canteen": "ಪ್ರಸ್ತುತ ಕ್ಯಾಂಟೀನ್", "Switch Campus / Canteen": "ಕ್ಯಾಂಪಸ್ / ಕ್ಯಾಂಟೀನ್ ಬದಲಿಸಿ", "Where are you eating?": "ನೀವು ಎಲ್ಲಿ ಊಟ ಮಾಡುತ್ತೀರಿ?", "Public canteens": "ಸಾರ್ವಜನಿಕ ಕ್ಯಾಂಟೀನ್‌ಗಳು", "Enter another approved code": "ಬೇರೆ ಅನುಮೋದಿತ ಕೋಡ್ ನಮೂದಿಸಿ", "Switch canteen": "ಕ್ಯಾಂಟೀನ್ ಬದಲಿಸಿ", "Show at": "ಇಲ್ಲಿ ತೋರಿಸಿ", "Verified HUNGRYZ Canteen": "ಪರಿಶೀಲಿಸಿದ HUNGRYZ ಕ್ಯಾಂಟೀನ್", Close: "ಮುಚ್ಚಿ", Name: "ಹೆಸರು", Email: "ಇಮೇಲ್", Campus: "ಕ್ಯಾಂಪಸ್",
  "Order placed. Pay at the counter when you pick it up.": "ಆರ್ಡರ್ ಆಗಿದೆ. ಪಿಕಪ್ ಮಾಡುವಾಗ ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿಸಿ.", "Payment confirmed. Your order is with the kitchen.": "ಪಾವತಿ ದೃಢಪಟ್ಟಿದೆ. ನಿಮ್ಮ ಆರ್ಡರ್ ಅಡುಗೆಮನೆಯಲ್ಲಿದೆ.", "Online payment isn't available at the moment.": "ಈಗ ಆನ್‌ಲೈನ್ ಪಾವತಿ ಲಭ್ಯವಿಲ್ಲ.", "Parcel orders are paid at the counter.": "ಪಾರ್ಸೆಲ್ ಆರ್ಡರ್‌ಗಳಿಗೆ ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿಸಬೇಕು.", "Coupon applied": "ಕೂಪನ್ ಅನ್ವಯಿಸಲಾಗಿದೆ", "Enter code": "ಕೋಡ್ ನಮೂದಿಸಿ", "Checking…": "ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…", "Why do you need a refund?": "ನಿಮಗೆ ಮರುಪಾವತಿ ಏಕೆ ಬೇಕು?", "Your orders, tracking and pickup QR codes will show up here.": "ನಿಮ್ಮ ಆರ್ಡರ್‌ಗಳು, ಟ್ರ್ಯಾಕಿಂಗ್ ಮತ್ತು ಪಿಕಪ್ QR ಕೋಡ್‌ಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.", "Your canteen is getting ready": "ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ಸಿದ್ಧವಾಗುತ್ತಿದೆ", "Refund requested": "ಮರುಪಾವತಿ ವಿನಂತಿಸಲಾಗಿದೆ", "Refund processing": "ಮರುಪಾವತಿ ಪ್ರಗತಿಯಲ್ಲಿದೆ", "Refund declined": "ಮರುಪಾವತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ", "Something went wrong": "ಏನೋ ತಪ್ಪಾಗಿದೆ", "This order was cancelled.": "ಈ ಆರ್ಡರ್ ರದ್ದಾಗಿದೆ.", "This order is waiting for payment.": "ಈ ಆರ್ಡರ್ ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ.", "Your last payment attempt failed.": "ನಿಮ್ಮ ಹಿಂದಿನ ಪಾವತಿ ವಿಫಲವಾಗಿದೆ.", "Your account isn't a customer account": "ಇದು ಗ್ರಾಹಕ ಖಾತೆಯಲ್ಲ", "Enter your campus code": "ನಿಮ್ಮ ಕ್ಯಾಂಪಸ್ ಕೋಡ್ ನಮೂದಿಸಿ", "Your canteen is in maintenance mode — customers can't place orders.": "ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ನಿರ್ವಹಣೆಯಲ್ಲಿದೆ — ಗ್ರಾಹಕರು ಆರ್ಡರ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.", "Order cancelled. Nothing was charged.": "ಆರ್ಡರ್ ರದ್ದಾಗಿದೆ. ಯಾವುದೇ ಹಣ ಕಡಿತವಾಗಿಲ್ಲ.", "Refund requested. We've emailed you a confirmation.": "ಮರುಪಾವತಿ ವಿನಂತಿಸಲಾಗಿದೆ. ದೃಢೀಕರಣ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ.",
};

const hiExtra: Record<string, string> = {
  "This account isn't a customer account": "यह ग्राहक खाता नहीं है", "Canteen owners use the Canteen Dashboard. Students, faculty and guests create an account from the sign-up page.": "कैंटीन मालिक कैंटीन डैशबोर्ड का उपयोग करते हैं। छात्र, शिक्षक और अतिथि साइन-अप पेज पर खाता बनाएं।",
  "Enter your campus code": "अपना कैंपस कोड दर्ज करें", "Your university or canteen shares a verified 7-character HUNGRY Z code. It opens that canteen's live menu.": "आपका विश्वविद्यालय या कैंटीन सत्यापित 7 अक्षरों का HUNGRY Z कोड साझा करता है। इससे उस कैंटीन का लाइव मेन्यू खुलता है।",
  "Switch Campus / Canteen": "कैंपस / कैंटीन बदलें", "Where are you eating?": "आप कहां खाएंगे?", "Enter another approved code": "दूसरा स्वीकृत कोड दर्ज करें", "Public canteens": "सार्वजनिक कैंटीन", "Switch canteen": "कैंटीन बदलें", current: "वर्तमान", "University / Canteen code": "विश्वविद्यालय / कैंटीन कोड",
  "Account details": "खाते का विवरण", "Current canteen": "वर्तमान कैंटीन", "Verified HUNGRYZ Canteen": "सत्यापित HUNGRYZ कैंटीन",  "Enter another approved code to open its live menu": "लाइव मेन्यू खोलने के लिए दूसरा स्वीकृत कोड दर्ज करें",
  "Order type": "ऑर्डर का प्रकार", "TEST MODE": "परीक्षण मोड", "Online payment isn't available at the moment.": "अभी ऑनलाइन भुगतान उपलब्ध नहीं है।", "Your cart is empty or too large.": "आपकी टोकरी खाली है या बहुत बड़ी है।", "Choose dine-in or parcel.": "यहीं खाने या पार्सल का विकल्प चुनें।", "Choose a payment method.": "भुगतान का तरीका चुनें।", "Parcel orders are paid at the counter.": "पार्सल ऑर्डर का भुगतान काउंटर पर होगा।", "Each item can be ordered 1–20 times.": "हर आइटम 1–20 बार ऑर्डर किया जा सकता है।", "This canteen isn't accepting orders right now.": "यह कैंटीन अभी ऑर्डर नहीं ले रही है।", "Some items are no longer available. Please review your cart.": "कुछ आइटम अब उपलब्ध नहीं हैं। कृपया अपनी टोकरी जांचें।", "Some items just sold out. Please review your cart.": "कुछ आइटम अभी स्टॉक खत्म हो गए। कृपया टोकरी जांचें।", "Prices changed while you were ordering. Please review your cart.": "ऑर्डर करते समय कीमतें बदल गईं। कृपया टोकरी जांचें।", "This coupon can't be used.": "यह कूपन इस्तेमाल नहीं किया जा सकता।", "Enter a valid coupon code.": "मान्य कूपन कोड दर्ज करें।", "Coupon code": "कूपन कोड", "Coupon removed.": "कूपन हटाया गया।", "Checking…": "जांच जारी है…", "Apply": "लागू करें", "Remove": "हटाएं",
  "View cart": "टोकरी देखें", "Opening payment…": "भुगतान विंडो खुल रही है…", "Placing order…": "ऑर्डर दिया जा रहा है…", "Payment is processing. We'll confirm your order as soon as Razorpay does.": "भुगतान जारी है। Razorpay की पुष्टि मिलते ही ऑर्डर की पुष्टि होगी।", "Payment failed. You can retry below.": "भुगतान विफल हुआ। आप नीचे फिर कोशिश कर सकते हैं।", "Payment not completed. You can pay or cancel from this order.": "भुगतान पूरा नहीं हुआ। आप इस ऑर्डर से भुगतान या रद्द कर सकते हैं।", "Order placed. Pay at the counter when you pick it up.": "ऑर्डर हो गया। पिकअप के समय काउंटर पर भुगतान करें।", "Order cancelled. Nothing was charged.": "ऑर्डर रद्द हुआ। कोई शुल्क नहीं लिया गया।", "This order was cancelled.": "यह ऑर्डर रद्द कर दिया गया।", "This order is waiting for payment.": "यह ऑर्डर भुगतान की प्रतीक्षा में है।", "Your last payment attempt failed.": "आपका पिछला भुगतान विफल हुआ।", "The kitchen starts once Razorpay confirms your payment. Unpaid orders are cancelled after 30 minutes.": "Razorpay से भुगतान की पुष्टि मिलते ही रसोई तैयारी शुरू करेगी। बिना भुगतान वाले ऑर्डर 30 मिनट बाद रद्द हो जाते हैं।", "Pay now": "अभी भुगतान करें", "Cancel order": "ऑर्डर रद्द करें", "Request a refund": "रिफंड का अनुरोध करें", "Why do you need a refund?": "आपको रिफंड क्यों चाहिए?", "Send request": "अनुरोध भेजें", "Refund requested. We've emailed you a confirmation.": "रिफंड का अनुरोध किया गया। पुष्टि ईमेल कर दी गई है।", "Pickup code": "पिकअप कोड", "Order ID": "ऑर्डर आईडी", "ready in ~": "लगभग इतने समय में तैयार: ", "Your orders, tracking and pickup QR codes will show up here.": "आपके ऑर्डर, ट्रैकिंग और पिकअप QR कोड यहां दिखेंगे।", "No orders yet": "अभी कोई ऑर्डर नहीं", "Today's picks": "आज के खास व्यंजन", "Quick bites": "झटपट नाश्ता", "Your canteen is getting ready": "आपकी कैंटीन तैयार हो रही है", "No menu yet": "अभी मेन्यू नहीं है", "Search dishes…": "व्यंजन खोजें…", "Only 2 left": "केवल 2 बचे", "Order now ↗": "अभी ऑर्डर करें ↗", "Add to cart": "टोकरी में जोड़ें", "Remove one": "एक हटाएं", "Add one": "एक जोड़ें",
  "Application under review": "आवेदन की समीक्षा जारी है", "Application rejected": "आवेदन अस्वीकृत", "Application not found": "आवेदन नहीं मिला", "Could not load your dashboard": "डैशबोर्ड लोड नहीं हो सका", "Use another account": "दूसरे खाते का उपयोग करें", "Try again": "फिर से कोशिश करें", "Canteen Owner Login": "कैंटीन मालिक लॉगिन", "Register your canteen": "अपनी कैंटीन पंजीकृत करें", "No approved canteen is linked to this account. Sign in with your 7-character Canteen Owner ID and Owner Password Code.": "इस खाते से कोई स्वीकृत कैंटीन जुड़ी नहीं है। अपने 7 अक्षर वाले कैंटीन मालिक आईडी और पासवर्ड कोड से साइन इन करें।",
  "Your canteen is in maintenance mode — customers can't place orders.": "आपकी कैंटीन रखरखाव में है — ग्राहक ऑर्डर नहीं दे सकते।", "Your menu is empty. Add your first item — it goes live for customers instantly.": "आपका मेन्यू खाली है। पहला आइटम जोड़ें — वह तुरंत ग्राहकों को दिखेगा।", "Save": "सहेजें", "Save template": "टेम्पलेट सहेजें", "Save template…": "टेम्पलेट सहेजा जा रहा है…", "Choose a JPG, PNG, WEBP, or AVIF image (up to 8 MB).": "JPG, PNG, WEBP या AVIF तस्वीर चुनें (अधिकतम 8 MB)।", "Available": "उपलब्ध", "Sold out": "स्टॉक खत्म", "Stock (empty = unlimited)": "स्टॉक (खाली छोड़ें = असीमित)", "Select food image": "खाने की तस्वीर चुनें", "Remove image": "तस्वीर हटाएं", "Item name": "आइटम का नाम", "Price (₹)": "कीमत (₹)", "Category (e.g. Meals)": "श्रेणी (जैसे भोजन)", "Preparation minutes": "तैयारी का समय (मिनट)", "Counter (e.g. Counter 1)": "काउंटर (जैसे काउंटर 1)", "Tag (optional, e.g. Bestseller)": "टैग (वैकल्पिक, जैसे बेस्टसेलर)", "Description": "विवरण", "Upload Food Image": "खाने की तस्वीर अपलोड करें", "Heading (optional)": "शीर्षक (वैकल्पिक)", "Description (optional)": "विवरण (वैकल्पिक)", Preview: "पूर्वावलोकन",  "Saving template…": "टेम्पलेट सहेजा जा रहा है…", "No orders yet. New orders appear here instantly.": "अभी कोई ऑर्डर नहीं है। नए ऑर्डर यहां तुरंत दिखेंगे।", "Mark paid & collected": "भुगतान और संग्रहित चिह्नित करें", "Cancel": "रद्द करें", "Dine-in": "यहीं खाएं", Parcel: "पार्सल", "Awaiting payment": "भुगतान की प्रतीक्षा", "Ready for pickup": "पिकअप के लिए तैयार", Preparing: "तैयार हो रहा है", Collected: "ले लिया गया", Placed: "ऑर्डर दिया गया", Cancelled: "रद्द",
};

const knExtra: Record<string, string> = {
  "This account isn't a customer account": "ಇದು ಗ್ರಾಹಕ ಖಾತೆಯಲ್ಲ", "Canteen owners use the Canteen Dashboard. Students, faculty and guests create an account from the sign-up page.": "ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರು ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಬಳಸುತ್ತಾರೆ. ವಿದ್ಯಾರ್ಥಿಗಳು, ಅಧ್ಯಾಪಕರು ಮತ್ತು ಅತಿಥಿಗಳು ಸೈನ್-ಅಪ್ ಪುಟದಲ್ಲಿ ಖಾತೆ ರಚಿಸಬಹುದು.",
  "Enter your campus code": "ನಿಮ್ಮ ಕ್ಯಾಂಪಸ್ ಕೋಡ್ ನಮೂದಿಸಿ", "Your university or canteen shares a verified 7-character HUNGRY Z code. It opens that canteen's live menu.": "ನಿಮ್ಮ ವಿಶ್ವವಿದ್ಯಾಲಯ ಅಥವಾ ಕ್ಯಾಂಟೀನ್ ಪರಿಶೀಲಿಸಿದ 7 ಅಕ್ಷರಗಳ HUNGRY Z ಕೋಡ್ ನೀಡುತ್ತದೆ. ಅದು ಕ್ಯಾಂಟೀನ್‌ನ ಲೈವ್ ಮೆನು ತೆರೆಯುತ್ತದೆ.", "Switch Campus / Canteen": "ಕ್ಯಾಂಪಸ್ / ಕ್ಯಾಂಟೀನ್ ಬದಲಿಸಿ", "Where are you eating?": "ನೀವು ಎಲ್ಲಿ ಊಟ ಮಾಡುತ್ತೀರಿ?", "Enter another approved code": "ಬೇರೆ ಅನುಮೋದಿತ ಕೋಡ್ ನಮೂದಿಸಿ", "Public canteens": "ಸಾರ್ವಜನಿಕ ಕ್ಯಾಂಟೀನ್‌ಗಳು", "Switch canteen": "ಕ್ಯಾಂಟೀನ್ ಬದಲಿಸಿ", current: "ಪ್ರಸ್ತುತ", "University / Canteen code": "ವಿಶ್ವವಿದ್ಯಾಲಯ / ಕ್ಯಾಂಟೀನ್ ಕೋಡ್", "Enter another approved code to open its live menu": "ಲೈವ್ ಮೆನು ತೆರೆಯಲು ಬೇರೆ ಅನುಮೋದಿತ ಕೋಡ್ ನಮೂದಿಸಿ",
  "TEST MODE": "ಪರೀಕ್ಷಾ ಮೋಡ್", "Choose dine-in or parcel.": "ಇಲ್ಲೇ ಊಟ ಅಥವಾ ಪಾರ್ಸೆಲ್ ಆಯ್ಕೆಮಾಡಿ.", "Choose a payment method.": "ಪಾವತಿ ವಿಧಾನ ಆಯ್ಕೆಮಾಡಿ.", "Each item can be ordered 1–20 times.": "ಪ್ರತಿ ಐಟಂ ಅನ್ನು 1–20 ಬಾರಿ ಆರ್ಡರ್ ಮಾಡಬಹುದು.", "This canteen isn't accepting orders right now.": "ಈ ಕ್ಯಾಂಟೀನ್ ಈಗ ಆರ್ಡರ್ ಸ್ವೀಕರಿಸುತ್ತಿಲ್ಲ.", "Some items are no longer available. Please review your cart.": "ಕೆಲವು ಐಟಂಗಳು ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಕಾರ್ಟ್ ಪರಿಶೀಲಿಸಿ.", "Some items just sold out. Please review your cart.": "ಕೆಲವು ಐಟಂಗಳ ಸ್ಟಾಕ್ ಈಗ ಖಾಲಿಯಾಗಿದೆ. ಕಾರ್ಟ್ ಪರಿಶೀಲಿಸಿ.", "Prices changed while you were ordering. Please review your cart.": "ಆರ್ಡರ್ ಮಾಡುವಾಗ ಬೆಲೆ ಬದಲಾಗಿದೆ. ಕಾರ್ಟ್ ಪರಿಶೀಲಿಸಿ.", "This coupon can't be used.": "ಈ ಕೂಪನ್ ಬಳಸಲಾಗುವುದಿಲ್ಲ.", "Enter a valid coupon code.": "ಮಾನ್ಯ ಕೂಪನ್ ಕೋಡ್ ನಮೂದಿಸಿ.", "Coupon code": "ಕೂಪನ್ ಕೋಡ್", "Coupon removed.": "ಕೂಪನ್ ತೆಗೆದುಹಾಕಲಾಗಿದೆ.", "Checking…": "ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…", "Your cart is empty or too large.": "ನಿಮ್ಮ ಕಾರ್ಟ್ ಖಾಲಿಯಾಗಿದೆ ಅಥವಾ ತುಂಬಾ ದೊಡ್ಡದಾಗಿದೆ.",
  "Opening payment…": "ಪಾವತಿ ವಿಂಡೋ ತೆರೆಯುತ್ತಿದೆ…", "Placing order…": "ಆರ್ಡರ್ ಮಾಡಲಾಗುತ್ತಿದೆ…", "Payment is processing. We'll confirm your order as soon as Razorpay does.": "ಪಾವತಿ ಪ್ರಕ್ರಿಯೆಯಲ್ಲಿದೆ. Razorpay ದೃಢೀಕರಿಸಿದ ತಕ್ಷಣ ಆರ್ಡರ್ ಖಚಿತಪಡಿಸುತ್ತೇವೆ.", "Payment failed. You can retry below.": "ಪಾವತಿ ವಿಫಲವಾಗಿದೆ. ಕೆಳಗೆ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "Payment not completed. You can pay or cancel from this order.": "ಪಾವತಿ ಪೂರ್ಣಗೊಂಡಿಲ್ಲ. ಈ ಆರ್ಡರ್‌ನಿಂದ ಪಾವತಿಸಿ ಅಥವಾ ರದ್ದುಮಾಡಿ.", "Order placed. Pay at the counter when you pick it up.": "ಆರ್ಡರ್ ಆಗಿದೆ. ಪಿಕಪ್ ಮಾಡುವಾಗ ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿಸಿ.", "The kitchen starts once Razorpay confirms your payment. Unpaid orders are cancelled after 30 minutes.": "Razorpay ಪಾವತಿ ದೃಢಪಡಿಸಿದ ನಂತರ ಅಡುಗೆಮನೆ ಪ್ರಾರಂಭಿಸುತ್ತದೆ. ಪಾವತಿಸದ ಆರ್ಡರ್‌ಗಳು 30 ನಿಮಿಷದ ಬಳಿಕ ರದ್ದಾಗುತ್ತವೆ.", "Pay now": "ಈಗ ಪಾವತಿಸಿ", "Cancel order": "ಆರ್ಡರ್ ರದ್ದುಮಾಡಿ", "Request a refund": "ಮರುಪಾವತಿ ವಿನಂತಿಸಿ", "Why do you need a refund?": "ನಿಮಗೆ ಮರುಪಾವತಿ ಏಕೆ ಬೇಕು?", "Send request": "ವಿನಂತಿ ಕಳುಹಿಸಿ", "Refund requested. We've emailed you a confirmation.": "ಮರುಪಾವತಿ ವಿನಂತಿಸಲಾಗಿದೆ. ದೃಢೀಕರಣ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ.", "Pickup code": "ಪಿಕಪ್ ಕೋಡ್", "Order ID": "ಆರ್ಡರ್ ಐಡಿ", "Your orders, tracking and pickup QR codes will show up here.": "ನಿಮ್ಮ ಆರ್ಡರ್‌ಗಳು, ಟ್ರ್ಯಾಕಿಂಗ್ ಮತ್ತು ಪಿಕಪ್ QR ಕೋಡ್‌ಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.", "No orders yet": "ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ", "Your canteen is getting ready": "ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ಸಿದ್ಧವಾಗುತ್ತಿದೆ", "Search dishes…": "ತಿನಿಸುಗಳನ್ನು ಹುಡುಕಿ…", "Only 2 left": "ಇನ್ನೂ 2 ಮಾತ್ರ", "Remove one": "ಒಂದನ್ನು ತೆಗೆದುಹಾಕಿ", "Add one": "ಒಂದನ್ನು ಸೇರಿಸಿ",
  "Application under review": "ಅರ್ಜಿಯ ಪರಿಶೀಲನೆ ನಡೆಯುತ್ತಿದೆ", "Application rejected": "ಅರ್ಜಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ", "Application not found": "ಅರ್ಜಿ ಕಂಡುಬಂದಿಲ್ಲ", "Could not load your dashboard": "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಲೋಡ್ ಆಗಲಿಲ್ಲ", "Use another account": "ಬೇರೆ ಖಾತೆ ಬಳಸಿ", "Try again": "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ", "Canteen Owner Login": "ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರ ಲಾಗಿನ್", "Register your canteen": "ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ನೋಂದಾಯಿಸಿ", "No approved canteen is linked to this account. Sign in with your 7-character Canteen Owner ID and Owner Password Code.": "ಈ ಖಾತೆಗೆ ಅನುಮೋದಿತ ಕ್ಯಾಂಟೀನ್ ಜೋಡಿಸಿಲ್ಲ. ನಿಮ್ಮ 7 ಅಕ್ಷರಗಳ ಮಾಲೀಕರ ಐಡಿ ಮತ್ತು ಪಾಸ್‌ವರ್ಡ್ ಕೋಡ್‌ನಿಂದ ಸೈನ್ ಇನ್ ಮಾಡಿ.",
  "Your menu is empty. Add your first item — it goes live for customers instantly.": "ನಿಮ್ಮ ಮೆನು ಖಾಲಿಯಾಗಿದೆ. ಮೊದಲ ಐಟಂ ಸೇರಿಸಿ — ಅದು ತಕ್ಷಣ ಗ್ರಾಹಕರಿಗೆ ಕಾಣಿಸುತ್ತದೆ.", "Choose a JPG, PNG, WEBP, or AVIF image (up to 8 MB).": "JPG, PNG, WEBP ಅಥವಾ AVIF ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ (ಗರಿಷ್ಠ 8 MB).", "No orders yet. New orders appear here instantly.": "ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ. ಹೊಸ ಆರ್ಡರ್‌ಗಳು ಇಲ್ಲಿ ತಕ್ಷಣ ಕಾಣಿಸುತ್ತವೆ.", "Mark paid & collected": "ಪಾವತಿ ಮತ್ತು ಸಂಗ್ರಹ ಗುರುತಿಸಿ", "Awaiting payment": "ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿದೆ", "Ready for pickup": "ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧ", "Dine-in": "ಇಲ್ಲೇ ಸೇವಿಸಿ", Parcel: "ಪಾರ್ಸೆಲ್", "Your canteen is in maintenance mode — customers can't place orders.": "ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ನಿರ್ವಹಣೆಯಲ್ಲಿದೆ — ಗ್ರಾಹಕರು ಆರ್ಡರ್ ಮಾಡಲು ಸಾಧ್ಯವಿಲ್ಲ.", "Order cancelled. Nothing was charged.": "ಆರ್ಡರ್ ರದ್ದಾಗಿದೆ. ಯಾವುದೇ ಹಣ ಕಡಿತವಾಗಿಲ್ಲ.",
};

const scannerAndStatusTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Verified HUNGRYZ Canteen": "सत्यापित HUNGRYZ कैंटीन", "HUNGRY AI": "HUNGRY AI", "Scan Any Food,": "किसी भी खाने को स्कैन करें,", "Know Its Nutrition": "उसके पोषण की जानकारी पाएं", "Use your camera or upload a photo to see food details and verified nutrition.": "खाने की जानकारी और सत्यापित पोषण विवरण देखने के लिए कैमरे से तस्वीर लें या अपलोड करें।",
    "Image received": "तस्वीर मिल गई", "Recognizing food": "खाने की पहचान हो रही है", "Fetching nutrition": "पोषण जानकारी ढूंढी जा रही है", "Calculating results": "नतीजे तैयार हो रहे हैं", "Scan Food": "खाना स्कैन करें", "Capture with camera": "कैमरे से तस्वीर लें", "Upload Image": "तस्वीर अपलोड करें", "Choose from Gallery": "गैलरी से चुनें", "Live food camera preview": "खाने का लाइव कैमरा पूर्वावलोकन", "Starting camera…": "कैमरा शुरू हो रहा है…", "Close camera": "कैमरा बंद करें", "Capture Food": "खाने की तस्वीर लें", "Switch camera": "कैमरा बदलें", Gallery: "गैलरी", "Open device camera": "डिवाइस कैमरा खोलें",
    "Calculating nutrition...": "पोषण की गणना हो रही है...", "Identifying your food...": "आपके खाने की पहचान हो रही है...", "Analysing with HUNGRY AI...": "HUNGRY AI से विश्लेषण हो रहा है...", "Retry scan": "दोबारा स्कैन करें", Close: "बंद करें", "Scan results": "स्कैन के नतीजे", ESTIMATES: "अनुमानित", "Scan Another": "दूसरा स्कैन करें", "AI identified ·": "AI ने पहचान की ·", "Estimated serving ·": "अनुमानित मात्रा ·", Protein: "प्रोटीन", Carbs: "कार्बोहाइड्रेट", Fat: "वसा", Fibre: "फाइबर", Sugar: "शुगर", "Values are estimates calculated from a verified nutrition database match.": "ये मान सत्यापित पोषण डेटाबेस के मिलान से निकले अनुमान हैं।", "Source: USDA FoodData Central": "स्रोत: USDA FoodData Central", "Correct food or serving": "खाना या मात्रा सुधारें", "Food name": "खाने का नाम", "Serving (g)": "मात्रा (ग्राम)", Update: "अपडेट करें", "Estimated values for guidance only.": "ये मान केवल मार्गदर्शन के लिए अनुमान हैं।", "COMING SOON": "जल्द आ रहा है", Version: "संस्करण",
    "Choose a food photo in an image format.": "खाने की तस्वीर किसी समर्थित इमेज फ़ॉर्मैट में चुनें।", "Choose a photo smaller than 20 MB.": "20 MB से छोटी तस्वीर चुनें।", "This file isn't a readable image.": "यह फ़ाइल पढ़ने योग्य तस्वीर नहीं है।", "This browser could not prepare the photo.": "यह ब्राउज़र तस्वीर तैयार नहीं कर सका।", "This photo is too large to scan. Choose a smaller image.": "तस्वीर स्कैन के लिए बहुत बड़ी है। छोटी तस्वीर चुनें।", "Could not load the scanner.": "स्कैनर लोड नहीं हो सका।", "Camera preview could not start. Check browser permissions and try again.": "कैमरा पूर्वावलोकन शुरू नहीं हो सका। ब्राउज़र अनुमति जांचकर फिर कोशिश करें।", "Live camera is unavailable here. Use the device camera or upload a photo.": "यहां लाइव कैमरा उपलब्ध नहीं है। डिवाइस कैमरा इस्तेमाल करें या तस्वीर अपलोड करें।", "Camera permission is blocked. Allow camera access in browser settings, or use the device camera or gallery.": "कैमरे की अनुमति बंद है। ब्राउज़र सेटिंग में अनुमति दें या डिवाइस कैमरा/गैलरी इस्तेमाल करें।", "No compatible camera was found. Use the device camera or upload a photo.": "कोई संगत कैमरा नहीं मिला। डिवाइस कैमरा इस्तेमाल करें या तस्वीर अपलोड करें।", "The camera is being used by another app. Close that app and try again.": "कैमरा किसी दूसरे ऐप में इस्तेमाल हो रहा है। वह ऐप बंद करके फिर कोशिश करें।", "Camera could not start. Check permissions, then try again or upload a photo.": "कैमरा शुरू नहीं हो सका। अनुमति जांचकर फिर कोशिश करें या तस्वीर अपलोड करें।", "Scan failed. Please try again.": "स्कैन नहीं हो सका। फिर कोशिश करें।", "Could not read this photo.": "यह तस्वीर पढ़ी नहीं जा सकी।", "Camera preview is still starting. Wait a moment, then capture again.": "कैमरा शुरू हो रहा है। थोड़ा रुककर फिर तस्वीर लें।", "This browser could not capture the photo.": "यह ब्राउज़र तस्वीर नहीं ले सका।", "Could not update food and portion.": "खाने और मात्रा को अपडेट नहीं किया जा सका।", "Free access active ·": "मुफ़्त सुविधा सक्रिय ·", "Your free month has ended.": "आपका मुफ़्त महीना समाप्त हो गया।", "HUNGRY Z SCANNER is available to student accounts only.": "HUNGRY Z SCANNER केवल छात्र खातों के लिए उपलब्ध है।", "Your scanner access is unavailable or has ended. Please reload the scanner.": "स्कैनर की सुविधा उपलब्ध नहीं है या समाप्त हो गई है। स्कैनर फिर से लोड करें।", "We couldn't verify scanner access. Please retry.": "स्कैनर की सुविधा की पुष्टि नहीं हो सकी। फिर कोशिश करें।", "No food was detected. Try a clearer food photo.": "खाना पहचान में नहीं आया। अधिक साफ तस्वीर आज़माएं।", "We couldn't analyse this photo. Please retry.": "तस्वीर का विश्लेषण नहीं हो सका। फिर कोशिश करें।", "Nutrition lookup is temporarily unavailable.": "पोषण जानकारी अभी उपलब्ध नहीं है।", "Verified nutrition lookup is not configured yet. No nutrition values are shown.": "सत्यापित पोषण जानकारी अभी सेट नहीं है। पोषण मान नहीं दिखाए जाएंगे।", "Verified nutrition lookup is temporarily unavailable. No nutrition values are shown.": "सत्यापित पोषण जानकारी अभी उपलब्ध नहीं है। पोषण मान नहीं दिखाए जाएंगे।",
  },
  kn: {
    "Verified HUNGRYZ Canteen": "ಪರಿಶೀಲಿಸಿದ HUNGRYZ ಕ್ಯಾಂಟೀನ್", "HUNGRY AI": "HUNGRY AI", "Scan Any Food,": "ಯಾವುದೇ ಆಹಾರವನ್ನು ಸ್ಕ್ಯಾನ್ ಮಾಡಿ,", "Know Its Nutrition": "ಅದರ ಪೌಷ್ಟಿಕಾಂಶ ತಿಳಿಯಿರಿ", "Use your camera or upload a photo to see food details and verified nutrition.": "ಆಹಾರದ ವಿವರ ಮತ್ತು ಪರಿಶೀಲಿಸಿದ ಪೌಷ್ಟಿಕಾಂಶ ನೋಡಲು ಕ್ಯಾಮೆರಾದಿಂದ ಚಿತ್ರ ತೆಗೆದು ಅಥವಾ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.",
    "Image received": "ಚಿತ್ರ ಬಂದಿದೆ", "Recognizing food": "ಆಹಾರವನ್ನು ಗುರುತಿಸಲಾಗುತ್ತಿದೆ", "Fetching nutrition": "ಪೌಷ್ಟಿಕಾಂಶ ಮಾಹಿತಿ ಪಡೆಯಲಾಗುತ್ತಿದೆ", "Calculating results": "ಫಲಿತಾಂಶ ಲೆಕ್ಕಿಸಲಾಗುತ್ತಿದೆ", "Scan Food": "ಆಹಾರ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ", "Capture with camera": "ಕ್ಯಾಮೆರಾದಿಂದ ಚಿತ್ರ ತೆಗೆಯಿರಿ", "Upload Image": "ಚಿತ್ರ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ", "Choose from Gallery": "ಗ್ಯಾಲರಿಯಿಂದ ಆಯ್ಕೆಮಾಡಿ", "Live food camera preview": "ಆಹಾರದ ಲೈವ್ ಕ್ಯಾಮೆರಾ ಪೂರ್ವವೀಕ್ಷಣೆ", "Starting camera…": "ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭವಾಗುತ್ತಿದೆ…", "Close camera": "ಕ್ಯಾಮೆರಾ ಮುಚ್ಚಿ", "Capture Food": "ಆಹಾರದ ಚಿತ್ರ ತೆಗೆಯಿರಿ", "Switch camera": "ಕ್ಯಾಮೆರಾ ಬದಲಿಸಿ", Gallery: "ಗ್ಯಾಲರಿ", "Open device camera": "ಸಾಧನದ ಕ್ಯಾಮೆರಾ ತೆರೆಯಿರಿ",
    "Calculating nutrition...": "ಪೌಷ್ಟಿಕಾಂಶ ಲೆಕ್ಕಿಸಲಾಗುತ್ತಿದೆ...", "Identifying your food...": "ನಿಮ್ಮ ಆಹಾರವನ್ನು ಗುರುತಿಸಲಾಗುತ್ತಿದೆ...", "Analysing with HUNGRY AI...": "HUNGRY AI ಮೂಲಕ ವಿಶ್ಲೇಷಿಸಲಾಗುತ್ತಿದೆ...", "Retry scan": "ಮತ್ತೆ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ", Close: "ಮುಚ್ಚಿ", "Scan results": "ಸ್ಕ್ಯಾನ್ ಫಲಿತಾಂಶಗಳು", ESTIMATES: "ಅಂದಾಜು", "Scan Another": "ಮತ್ತೊಂದು ಸ್ಕ್ಯಾನ್", "AI identified ·": "AI ಗುರುತಿಸಿದೆ ·", "Estimated serving ·": "ಅಂದಾಜು ಪ್ರಮಾಣ ·", Protein: "ಪ್ರೋಟೀನ್", Carbs: "ಕಾರ್ಬೊಹೈಡ್ರೇಟ್", Fat: "ಕೊಬ್ಬು", Fibre: "ನಾರು", Sugar: "ಸಕ್ಕರೆ", "Values are estimates calculated from a verified nutrition database match.": "ಇವು ಪರಿಶೀಲಿಸಿದ ಪೌಷ್ಟಿಕಾಂಶ ಡೇಟಾಬೇಸ್ ಹೊಂದಾಣಿಕೆಯಿಂದ ಲೆಕ್ಕಿಸಿದ ಅಂದಾಜು ಮೌಲ್ಯಗಳು.", "Source: USDA FoodData Central": "ಮೂಲ: USDA FoodData Central", "Correct food or serving": "ಆಹಾರ ಅಥವಾ ಪ್ರಮಾಣ ತಿದ್ದುಪಡಿ", "Food name": "ಆಹಾರದ ಹೆಸರು", "Serving (g)": "ಪ್ರಮಾಣ (ಗ್ರಾಂ)", Update: "ನವೀಕರಿಸಿ", "Estimated values for guidance only.": "ಈ ಅಂದಾಜು ಮೌಲ್ಯಗಳು ಮಾರ್ಗದರ್ಶನಕ್ಕಾಗಿ ಮಾತ್ರ.", "COMING SOON": "ಶೀಘ್ರದಲ್ಲೇ ಬರಲಿದೆ", Version: "ಆವೃತ್ತಿ",
    "Choose a food photo in an image format.": "ಬೆಂಬಲಿತ ಚಿತ್ರ ಸ್ವರೂಪದಲ್ಲಿರುವ ಆಹಾರದ ಫೋಟೋ ಆಯ್ಕೆಮಾಡಿ.", "Choose a photo smaller than 20 MB.": "20 MB ಗಿಂತ ಚಿಕ್ಕ ಫೋಟೋ ಆಯ್ಕೆಮಾಡಿ.", "This file isn't a readable image.": "ಈ ಫೈಲ್ ಓದಬಹುದಾದ ಚಿತ್ರವಲ್ಲ.", "This browser could not prepare the photo.": "ಈ ಬ್ರೌಸರ್ ಫೋಟೋವನ್ನು ಸಿದ್ಧಪಡಿಸಲಾಗಲಿಲ್ಲ.", "This photo is too large to scan. Choose a smaller image.": "ಈ ಫೋಟೋ ಸ್ಕ್ಯಾನ್ ಮಾಡಲು ತುಂಬಾ ದೊಡ್ಡದು. ಚಿಕ್ಕ ಫೋಟೋ ಆಯ್ಕೆಮಾಡಿ.", "Could not load the scanner.": "ಸ್ಕ್ಯಾನರ್ ಲೋಡ್ ಆಗಲಿಲ್ಲ.", "Camera preview could not start. Check browser permissions and try again.": "ಕ್ಯಾಮೆರಾ ಪೂರ್ವವೀಕ್ಷಣೆ ಪ್ರಾರಂಭವಾಗಲಿಲ್ಲ. ಬ್ರೌಸರ್ ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "Live camera is unavailable here. Use the device camera or upload a photo.": "ಇಲ್ಲಿ ಲೈವ್ ಕ್ಯಾಮೆರಾ ಲಭ್ಯವಿಲ್ಲ. ಸಾಧನದ ಕ್ಯಾಮೆರಾ ಬಳಸಿ ಅಥವಾ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.", "Camera permission is blocked. Allow camera access in browser settings, or use the device camera or gallery.": "ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬ್ರೌಸರ್ ಸೆಟ್ಟಿಂಗ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ ಅಥವಾ ಸಾಧನದ ಕ್ಯಾಮೆರಾ/ಗ್ಯಾಲರಿ ಬಳಸಿ.", "No compatible camera was found. Use the device camera or upload a photo.": "ಹೊಂದುವ ಕ್ಯಾಮೆರಾ ಕಂಡುಬಂದಿಲ್ಲ. ಸಾಧನದ ಕ್ಯಾಮೆರಾ ಬಳಸಿ ಅಥವಾ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.", "The camera is being used by another app. Close that app and try again.": "ಕ್ಯಾಮೆರಾವನ್ನು ಬೇರೆ ಆ್ಯಪ್ ಬಳಸುತ್ತಿದೆ. ಆ್ಯಪ್ ಮುಚ್ಚಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "Camera could not start. Check permissions, then try again or upload a photo.": "ಕ್ಯಾಮೆರಾ ಪ್ರಾರಂಭವಾಗಲಿಲ್ಲ. ಅನುಮತಿ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ ಅಥವಾ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.", "Scan failed. Please try again.": "ಸ್ಕ್ಯಾನ್ ವಿಫಲವಾಗಿದೆ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "Could not read this photo.": "ಈ ಫೋಟೋ ಓದಲಾಗಲಿಲ್ಲ.", "Camera preview is still starting. Wait a moment, then capture again.": "ಕ್ಯಾಮೆರಾ ಇನ್ನೂ ಪ್ರಾರಂಭವಾಗುತ್ತಿದೆ. ಕ್ಷಣ ಕಾಯ್ದು ಮತ್ತೆ ಚಿತ್ರ ತೆಗೆಯಿರಿ.", "This browser could not capture the photo.": "ಈ ಬ್ರೌಸರ್ ಫೋಟೋ ತೆಗೆಯಲಾಗಲಿಲ್ಲ.", "Could not update food and portion.": "ಆಹಾರ ಮತ್ತು ಪ್ರಮಾಣ ನವೀಕರಿಸಲಾಗಲಿಲ್ಲ.", "Free access active ·": "ಉಚಿತ ಪ್ರವೇಶ ಸಕ್ರಿಯ ·", "Your free month has ended.": "ನಿಮ್ಮ ಉಚಿತ ತಿಂಗಳು ಮುಗಿದಿದೆ.", "HUNGRY Z SCANNER is available to student accounts only.": "HUNGRY Z SCANNER ವಿದ್ಯಾರ್ಥಿ ಖಾತೆಗಳಿಗೆ ಮಾತ್ರ ಲಭ್ಯ.", "Your scanner access is unavailable or has ended. Please reload the scanner.": "ಸ್ಕ್ಯಾನರ್ ಪ್ರವೇಶ ಲಭ್ಯವಿಲ್ಲ ಅಥವಾ ಮುಗಿದಿದೆ. ಸ್ಕ್ಯಾನರ್ ಮರುಲೋಡ್ ಮಾಡಿ.", "We couldn't verify scanner access. Please retry.": "ಸ್ಕ್ಯಾನರ್ ಪ್ರವೇಶ ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "No food was detected. Try a clearer food photo.": "ಆಹಾರ ಪತ್ತೆಯಾಗಲಿಲ್ಲ. ಸ್ಪಷ್ಟವಾದ ಫೋಟೋ ಪ್ರಯತ್ನಿಸಿ.", "We couldn't analyse this photo. Please retry.": "ಈ ಫೋಟೋ ವಿಶ್ಲೇಷಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "Nutrition lookup is temporarily unavailable.": "ಪೌಷ್ಟಿಕಾಂಶ ಮಾಹಿತಿ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ.", "Verified nutrition lookup is not configured yet. No nutrition values are shown.": "ಪರಿಶೀಲಿಸಿದ ಪೌಷ್ಟಿಕಾಂಶ ಹುಡುಕಾಟ ಇನ್ನೂ ಹೊಂದಿಸಲಾಗಿಲ್ಲ. ಪೌಷ್ಟಿಕಾಂಶ ಮೌಲ್ಯ ತೋರಿಸಲಾಗುವುದಿಲ್ಲ.", "Verified nutrition lookup is temporarily unavailable. No nutrition values are shown.": "ಪರಿಶೀಲಿಸಿದ ಪೌಷ್ಟಿಕಾಂಶ ಮಾಹಿತಿ ತಾತ್ಕಾಲಿಕವಾಗಿ ಲಭ್ಯವಿಲ್ಲ. ಮೌಲ್ಯ ತೋರಿಸಲಾಗುವುದಿಲ್ಲ.",
  },
};

const studentDashboardTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Orders are paused.": "ऑर्डर फिलहाल बंद हैं।", "Back to HUNGRY Z": "HUNGRY Z पर वापस जाएं", "Order Details": "ऑर्डर का विवरण", Customer: "ग्राहक", Canteen: "कैंटीन", "Order status": "ऑर्डर की स्थिति", "Date and time": "तारीख और समय", "Food items": "खाने की चीज़ें", "Download Bill": "बिल डाउनलोड करें", "Refund reason": "रिफंड का कारण", "Privacy Policy": "गोपनीयता नीति", "Terms &amp; Conditions": "नियम और शर्तें", "Rate Us": "हमें रेट करें", "Share a rating and comments": "रेटिंग और टिप्पणी साझा करें", "Feedback &amp; Report": "सुझाव और रिपोर्ट", "Order, payment or account help": "ऑर्डर, भुगतान या खाते में सहायता", "HUNGRY AI": "HUNGRY AI", "Upload food photo from gallery": "गैलरी से खाने की तस्वीर अपलोड करें", "Your captured or uploaded food": "आपका खींचा या अपलोड किया हुआ भोजन", "Coming soon": "जल्द आ रहा है", "Scan results": "स्कैन के नतीजे", "Your rating": "आपकी रेटिंग", "What is this about?": "यह किस बारे में है?", "Close legal information": "कानूनी जानकारी बंद करें", "Questions or requests:": "प्रश्न या अनुरोध:",
  },
  kn: {
    "Orders are paused.": "ಆರ್ಡರ್‌ಗಳು ತಾತ್ಕಾಲಿಕವಾಗಿ ನಿಲ್ಲಿಸಲಾಗಿದೆ.", "Back to HUNGRY Z": "HUNGRY Z ಗೆ ಹಿಂತಿರುಗಿ", "Order Details": "ಆರ್ಡರ್ ವಿವರಗಳು", Customer: "ಗ್ರಾಹಕರು", Canteen: "ಕ್ಯಾಂಟೀನ್", "Order status": "ಆರ್ಡರ್ ಸ್ಥಿತಿ", "Date and time": "ದಿನಾಂಕ ಮತ್ತು ಸಮಯ", "Food items": "ಆಹಾರ ಪದಾರ್ಥಗಳು", "Download Bill": "ಬಿಲ್ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ", "Refund reason": "ಮರುಪಾವತಿ ಕಾರಣ", "Privacy Policy": "ಗೌಪ್ಯತಾ ನೀತಿ", "Terms &amp; Conditions": "ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು", "Rate Us": "ನಮಗೆ ರೇಟಿಂಗ್ ನೀಡಿ", "Share a rating and comments": "ರೇಟಿಂಗ್ ಮತ್ತು ಅಭಿಪ್ರಾಯ ಹಂಚಿಕೊಳ್ಳಿ", "Feedback &amp; Report": "ಪ್ರತಿಕ್ರಿಯೆ ಮತ್ತು ವರದಿ", "Order, payment or account help": "ಆರ್ಡರ್, ಪಾವತಿ ಅಥವಾ ಖಾತೆ ಸಹಾಯ", "HUNGRY AI": "HUNGRY AI", "Upload food photo from gallery": "ಗ್ಯಾಲರಿಯಿಂದ ಆಹಾರದ ಚಿತ್ರ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ", "Your captured or uploaded food": "ನೀವು ತೆಗೆದ ಅಥವಾ ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ ಆಹಾರ", "Coming soon": "ಶೀಘ್ರದಲ್ಲೇ ಬರಲಿದೆ", "Scan results": "ಸ್ಕ್ಯಾನ್ ಫಲಿತಾಂಶಗಳು", "Your rating": "ನಿಮ್ಮ ರೇಟಿಂಗ್", "What is this about?": "ಇದು ಯಾವುದಕ್ಕೆ ಸಂಬಂಧಿಸಿದೆ?", "Close legal information": "ಕಾನೂನು ಮಾಹಿತಿಯನ್ನು ಮುಚ್ಚಿ", "Questions or requests:": "ಪ್ರಶ್ನೆಗಳು ಅಥವಾ ವಿನಂತಿಗಳು:",
  },
};

const scannerProductTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Version 1.0": "संस्करण 1.0", "Version 2.0": "संस्करण 2.0", "Version 3.0": "संस्करण 3.0", "AVAILABLE NOW": "अभी उपलब्ध", "COMING SOON": "जल्द आ रहा है", "Features:": "विशेषताएं:",
    "AI-powered food recognition and nutrition analysis.": "AI से भोजन की पहचान और पोषण विश्लेषण।", "Camera scanning": "कैमरे से स्कैन", "Gallery upload": "गैलरी से अपलोड", "Food identification": "भोजन की पहचान", "Portion estimation": "मात्रा का अनुमान", Calories: "कैलोरी", Protein: "प्रोटीन", Carbohydrates: "कार्बोहाइड्रेट", Fats: "वसा", Fibre: "फाइबर", Sugar: "शुगर",
    "Your personal AI nutrition coach.": "आपका व्यक्तिगत AI पोषण मार्गदर्शक।", "Daily nutrition tracking": "दैनिक पोषण ट्रैकिंग", "Personalised food recommendations": "आपके लिए भोजन सुझाव", "Meal planning": "भोजन की योजना", "Nutrition reports": "पोषण रिपोर्ट", "AI nutrition chat": "AI पोषण चैट",
    "Advanced AI-powered nutrition intelligence.": "उन्नत AI-संचालित पोषण जानकारी।", "Multiple food recognition": "कई खाद्य पदार्थों की पहचान", "Advanced portion analysis": "उन्नत मात्रा विश्लेषण", "Detailed nutritional insights": "पोषण की विस्तृत जानकारी", "Intelligent meal analysis": "स्मार्ट भोजन विश्लेषण",
    "THANK YOU FOR CHOOSING HUNGRY Z! ❤️": "HUNGRY Z चुनने के लिए धन्यवाद! ❤️", "Enjoyed your experience? Follow us and join our community for exclusive updates and announcements about FREE discount coupons when available.": "आपका अनुभव अच्छा रहा? खास अपडेट और मुफ़्त डिस्काउंट कूपन उपलब्ध होने पर उनकी घोषणाओं के लिए हमें फ़ॉलो करें और समुदाय से जुड़ें।", "Follow & Join HUNGRY Z": "HUNGRY Z को फ़ॉलो करें और जुड़ें", "Join us, comment \"HUNGRYZ\" and stay connected for exclusive coupon announcements!": "हमसे जुड़ें, \"HUNGRYZ\" टिप्पणी करें और खास कूपन घोषणाओं के लिए जुड़े रहें!", "Close thank-you message": "धन्यवाद संदेश बंद करें", "Follow HUNGRY Z on Instagram": "Instagram पर HUNGRY Z को फ़ॉलो करें", "Follow HUNGRY Z on WhatsApp": "WhatsApp पर HUNGRY Z से जुड़ें", "Follow HUNGRY Z on LinkedIn": "LinkedIn पर HUNGRY Z को फ़ॉलो करें",
  },
  kn: {
    "Version 1.0": "ಆವೃತ್ತಿ 1.0", "Version 2.0": "ಆವೃತ್ತಿ 2.0", "Version 3.0": "ಆವೃತ್ತಿ 3.0", "AVAILABLE NOW": "ಈಗ ಲಭ್ಯವಿದೆ", "COMING SOON": "ಶೀಘ್ರದಲ್ಲೇ ಬರಲಿದೆ", "Features:": "ವೈಶಿಷ್ಟ್ಯಗಳು:",
    "AI-powered food recognition and nutrition analysis.": "AI ಆಧಾರಿತ ಆಹಾರ ಗುರುತಿಸುವಿಕೆ ಮತ್ತು ಪೌಷ್ಟಿಕಾಂಶ ವಿಶ್ಲೇಷಣೆ.", "Camera scanning": "ಕ್ಯಾಮೆರಾ ಸ್ಕ್ಯಾನಿಂಗ್", "Gallery upload": "ಗ್ಯಾಲರಿಯಿಂದ ಅಪ್‌ಲೋಡ್", "Food identification": "ಆಹಾರ ಗುರುತಿಸುವಿಕೆ", "Portion estimation": "ಪ್ರಮಾಣದ ಅಂದಾಜು", Calories: "ಕ್ಯಾಲೊರಿಗಳು", Protein: "ಪ್ರೋಟೀನ್", Carbohydrates: "ಕಾರ್ಬೊಹೈಡ್ರೇಟ್‌ಗಳು", Fats: "ಕೊಬ್ಬುಗಳು", Fibre: "ನಾರು", Sugar: "ಸಕ್ಕರೆ",
    "Your personal AI nutrition coach.": "ನಿಮ್ಮ ವೈಯಕ್ತಿಕ AI ಪೌಷ್ಟಿಕಾಂಶ ಮಾರ್ಗದರ್ಶಿ.", "Daily nutrition tracking": "ದೈನಂದಿನ ಪೌಷ್ಟಿಕಾಂಶ ಟ್ರ್ಯಾಕಿಂಗ್", "Personalised food recommendations": "ನಿಮಗೆ ತಕ್ಕ ಆಹಾರ ಸಲಹೆಗಳು", "Meal planning": "ಊಟದ ಯೋಜನೆ", "Nutrition reports": "ಪೌಷ್ಟಿಕಾಂಶ ವರದಿಗಳು", "AI nutrition chat": "AI ಪೌಷ್ಟಿಕಾಂಶ ಚಾಟ್",
    "Advanced AI-powered nutrition intelligence.": "ಸುಧಾರಿತ AI ಆಧಾರಿತ ಪೌಷ್ಟಿಕಾಂಶ ಬುದ್ಧಿಮತ್ತೆ.", "Multiple food recognition": "ಹಲವು ಆಹಾರಗಳ ಗುರುತಿಸುವಿಕೆ", "Advanced portion analysis": "ಸುಧಾರಿತ ಪ್ರಮಾಣ ವಿಶ್ಲೇಷಣೆ", "Detailed nutritional insights": "ವಿಸ್ತೃತ ಪೌಷ್ಟಿಕಾಂಶ ಮಾಹಿತಿ", "Intelligent meal analysis": "ಬುದ್ಧಿವಂತ ಊಟದ ವಿಶ್ಲೇಷಣೆ",
    "THANK YOU FOR CHOOSING HUNGRY Z! ❤️": "HUNGRY Z ಆಯ್ಕೆ ಮಾಡಿದಕ್ಕಾಗಿ ಧನ್ಯವಾದಗಳು! ❤️", "Enjoyed your experience? Follow us and join our community for exclusive updates and announcements about FREE discount coupons when available.": "ನಿಮ್ಮ ಅನುಭವ ಇಷ್ಟವಾಯಿತೇ? ವಿಶೇಷ ಸುದ್ದಿಗಳು ಮತ್ತು ಉಚಿತ ರಿಯಾಯಿತಿ ಕೂಪನ್‌ಗಳು ಲಭ್ಯವಾದಾಗ ಅವುಗಳ ಪ್ರಕಟಣೆಗಳಿಗಾಗಿ ನಮ್ಮನ್ನು ಫಾಲೋ ಮಾಡಿ, ಸಮುದಾಯಕ್ಕೆ ಸೇರಿ!", "Follow & Join HUNGRY Z": "HUNGRY Z ಅನ್ನು ಫಾಲೋ ಮಾಡಿ ಮತ್ತು ಸೇರಿ", "Join us, comment \"HUNGRYZ\" and stay connected for exclusive coupon announcements!": "ನಮ್ಮೊಂದಿಗೆ ಸೇರಿ, \"HUNGRYZ\" ಎಂದು ಕಾಮೆಂಟ್ ಮಾಡಿ ಮತ್ತು ವಿಶೇಷ ಕೂಪನ್ ಪ್ರಕಟಣೆಗಳಿಗಾಗಿ ಸಂಪರ್ಕದಲ್ಲಿರಿ!", "Close thank-you message": "ಧನ್ಯವಾದ ಸಂದೇಶ ಮುಚ್ಚಿ", "Follow HUNGRY Z on Instagram": "Instagram ನಲ್ಲಿ HUNGRY Z ಅನ್ನು ಫಾಲೋ ಮಾಡಿ", "Follow HUNGRY Z on WhatsApp": "WhatsApp ನಲ್ಲಿ HUNGRY Z ಗೆ ಸೇರಿ", "Follow HUNGRY Z on LinkedIn": "LinkedIn ನಲ್ಲಿ HUNGRY Z ಅನ್ನು ಫಾಲೋ ಮಾಡಿ",
  },
};

const authTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Create Account": "खाता बनाएं", Login: "लॉग इन", "I am a": "मैं हूँ", student: "छात्र", faculty: "संकाय सदस्य", guest: "अतिथि",
    "Full name": "पूरा नाम", "Registration number": "पंजीकरण संख्या", "Registration number (optional)": "पंजीकरण संख्या (वैकल्पिक)", Email: "ईमेल",
    "Password (8+ characters)": "पासवर्ड (कम से कम 8 अक्षर)", Password: "पासवर्ड", "Creating account…": "खाता बनाया जा रहा है…", "Account created": "खाता बन गया",
    "Log in with": "इससे लॉग इन करें", "and your password to continue.": "और जारी रखने के लिए अपना पासवर्ड दर्ज करें।", "Go to Login": "लॉग इन पर जाएं",
    "Logging in…": "लॉग इन हो रहा है…", "Please confirm your email first.": "पहले अपने ईमेल की पुष्टि करें।", "Wrong email or password.": "ईमेल या पासवर्ड गलत है।",
    "Forgot your password or having trouble logging in?": "पासवर्ड भूल गए हैं या लॉग इन करने में परेशानी हो रही है?", "Login help": "लॉग इन सहायता",
    "Please contact our support team at": "कृपया हमारी सहायता टीम से संपर्क करें:", "for assistance.": "सहायता के लिए।", "We're happy to help!": "हमें मदद करके खुशी होगी!",
    "OK": "ठीक है", Close: "बंद करें", "Follow & Join HUNGRY Z": "HUNGRY Z को फ़ॉलो करें और जुड़ें",
    "Follow HUNGRY Z on Instagram": "Instagram पर HUNGRY Z को फ़ॉलो करें", "Follow HUNGRY Z on WhatsApp": "WhatsApp पर HUNGRY Z से जुड़ें", "Follow HUNGRY Z on LinkedIn": "LinkedIn पर HUNGRY Z को फ़ॉलो करें",
  },
  kn: {
    "Create Account": "ಖಾತೆ ರಚಿಸಿ", Login: "ಲಾಗಿನ್", "I am a": "ನಾನು", student: "ವಿದ್ಯಾರ್ಥಿ", faculty: "ಅಧ್ಯಾಪಕರು", guest: "ಅತಿಥಿ",
    "Full name": "ಪೂರ್ಣ ಹೆಸರು", "Registration number": "ನೋಂದಣಿ ಸಂಖ್ಯೆ", "Registration number (optional)": "ನೋಂದಣಿ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)", Email: "ಇಮೇಲ್",
    "Password (8+ characters)": "ಪಾಸ್‌ವರ್ಡ್ (ಕನಿಷ್ಠ 8 ಅಕ್ಷರಗಳು)", Password: "ಪಾಸ್‌ವರ್ಡ್", "Creating account…": "ಖಾತೆ ರಚಿಸಲಾಗುತ್ತಿದೆ…", "Account created": "ಖಾತೆ ರಚಿಸಲಾಗಿದೆ",
    "Log in with": "ಇದರಿಂದ ಲಾಗಿನ್ ಮಾಡಿ", "and your password to continue.": "ಮತ್ತು ಮುಂದುವರಿಯಲು ಪಾಸ್‌ವರ್ಡ್ ನಮೂದಿಸಿ.", "Go to Login": "ಲಾಗಿನ್‌ಗೆ ಹೋಗಿ",
    "Logging in…": "ಲಾಗಿನ್ ಆಗುತ್ತಿದೆ…", "Please confirm your email first.": "ಮೊದಲು ನಿಮ್ಮ ಇಮೇಲ್ ದೃಢೀಕರಿಸಿ.", "Wrong email or password.": "ಇಮೇಲ್ ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ತಪ್ಪಾಗಿದೆ.",
    "Forgot your password or having trouble logging in?": "ಪಾಸ್‌ವರ್ಡ್ ಮರೆತಿರಾ ಅಥವಾ ಲಾಗಿನ್ ಮಾಡಲು ತೊಂದರೆಯಾಗುತ್ತಿದೆಯೇ?", "Login help": "ಲಾಗಿನ್ ಸಹಾಯ",
    "Please contact our support team at": "ಸಹಾಯಕ್ಕಾಗಿ ನಮ್ಮ ಬೆಂಬಲ ತಂಡವನ್ನು ಸಂಪರ್ಕಿಸಿ:", "for assistance.": "ಸಹಾಯಕ್ಕಾಗಿ.", "We're happy to help!": "ಸಹಾಯ ಮಾಡಲು ನಮಗೆ ಸಂತೋಷ!",
    "OK": "ಸರಿ", Close: "ಮುಚ್ಚಿ", "Follow & Join HUNGRY Z": "HUNGRY Z ಅನ್ನು ಫಾಲೋ ಮಾಡಿ ಮತ್ತು ಸೇರಿ",
    "Follow HUNGRY Z on Instagram": "Instagram ನಲ್ಲಿ HUNGRY Z ಅನ್ನು ಫಾಲೋ ಮಾಡಿ", "Follow HUNGRY Z on WhatsApp": "WhatsApp ನಲ್ಲಿ HUNGRY Z ಗೆ ಸೇರಿ", "Follow HUNGRY Z on LinkedIn": "LinkedIn ನಲ್ಲಿ HUNGRY Z ಅನ್ನು ಫಾಲೋ ಮಾಡಿ",
  },
};

Object.assign(scannerProductTranslations.hi, {
  "Completed orders": "पूरे हुए ऑर्डर", "Total AI usages": "कुल AI उपयोग", "Used usages": "उपयोग किए गए",
  "Usages remaining": "शेष उपयोग", "Every 15 completed food orders unlock one HUNGRY AI usage.": "हर 15 पूरे हुए फूड ऑर्डर पर HUNGRY AI का एक उपयोग मिलता है।",
  "Personalized food insight": "आपके लिए खाने की सलाह",
  "This scan request was already used. Start a new scan to continue.": "यह स्कैन अनुरोध पहले ही इस्तेमाल हो चुका है। जारी रखने के लिए नया स्कैन शुरू करें।",
});
Object.assign(scannerProductTranslations.kn, {
  "Completed orders": "ಪೂರ್ಣಗೊಂಡ ಆರ್ಡರ್‌ಗಳು", "Total AI usages": "ಒಟ್ಟು AI ಬಳಕೆಗಳು", "Used usages": "ಬಳಸಿದ ಬಳಕೆಗಳು",
  "Usages remaining": "ಉಳಿದ ಬಳಕೆಗಳು", "Every 15 completed food orders unlock one HUNGRY AI usage.": "ಪ್ರತಿ 15 ಪೂರ್ಣಗೊಂಡ ಆಹಾರ ಆರ್ಡರ್‌ಗೆ ಒಂದು HUNGRY AI ಬಳಕೆ ಸಿಗುತ್ತದೆ.",
  "Personalized food insight": "ನಿಮಗಾಗಿ ಆಹಾರ ಸಲಹೆ",
  "This scan request was already used. Start a new scan to continue.": "ಈ ಸ್ಕ್ಯಾನ್ ವಿನಂತಿಯನ್ನು ಈಗಾಗಲೇ ಬಳಸಲಾಗಿದೆ. ಮುಂದುವರಿಸಲು ಹೊಸ ಸ್ಕ್ಯಾನ್ ಪ್ರಾರಂಭಿಸಿ.",
});

Object.assign(scannerProductTranslations.hi, {
  "Available to Students, Faculty and Guests with eligible completed food orders.": "पात्र पूरे किए गए फ़ूड ऑर्डर वाले Student, Faculty और Guest खाते इसका उपयोग कर सकते हैं।",
  "HUNGRY AI access requires an eligible Student, Faculty or Guest account and completed food orders.": "HUNGRY AI के लिए पात्र Student, Faculty या Guest खाता और पूरे किए गए फ़ूड ऑर्डर आवश्यक हैं।",
  "ORDER-BASED ACCESS": "ऑर्डर आधारित उपयोग",
  "One eligible completed food order provides one AI usage.": "हर पात्र पूर्ण फ़ूड ऑर्डर पर AI का एक उपयोग मिलता है।",
});
Object.assign(scannerProductTranslations.kn, {
  "Available to Students, Faculty and Guests with eligible completed food orders.": "ಅರ್ಹವಾಗಿ ಪೂರ್ಣಗೊಂಡ ಆಹಾರ ಆರ್ಡರ್‌ಗಳಿರುವ ವಿದ್ಯಾರ್ಥಿ, ಅಧ್ಯಾಪಕ ಮತ್ತು ಅತಿಥಿ ಖಾತೆಗಳಿಗೆ ಲಭ್ಯ.",
  "HUNGRY AI access requires an eligible Student, Faculty or Guest account and completed food orders.": "HUNGRY AI ಬಳಸಲು ಅರ್ಹ ವಿದ್ಯಾರ್ಥಿ, ಅಧ್ಯಾಪಕ ಅಥವಾ ಅತಿಥಿ ಖಾತೆ ಮತ್ತು ಪೂರ್ಣಗೊಂಡ ಆಹಾರ ಆರ್ಡರ್‌ಗಳು ಅಗತ್ಯ.",
  "ORDER-BASED ACCESS": "ಆರ್ಡರ್ ಆಧಾರಿತ ಪ್ರವೇಶ",
  "One eligible completed food order provides one AI usage.": "ಪ್ರತಿ ಅರ್ಹ ಪೂರ್ಣಗೊಂಡ ಆಹಾರ ಆರ್ಡರ್‌ಗೆ ಒಂದು AI ಬಳಕೆ ಲಭ್ಯ.",
});

const canteenPOSTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "ONLINE ORDERS": "ऑनलाइन ऑर्डर", "OFFLINE POS": "ऑफ़लाइन POS", "FACULTY EVENTS": "फैकल्टी कार्यक्रम", "CHANGE TEMPLATE": "टेम्पलेट बदलें", "ANALYTICS": "विश्लेषण", "ONLINE BUSINESS INSIGHTS": "ऑनलाइन कारोबार की जानकारी", "Held orders": "रोक रखे ऑर्डर", "No held bills on this device.": "इस डिवाइस पर कोई रोका हुआ बिल नहीं है।", "Current bill": "मौजूदा बिल", "Selected items": "चुने गए आइटम", "Items in bill": "बिल में आइटम", "Search dishes by name or category": "नाम या श्रेणी से व्यंजन खोजें", "No matching dishes": "मेल खाते व्यंजन नहीं मिले", "No available menu items": "मेन्यू आइटम उपलब्ध नहीं हैं", "Tap menu items to add them to this bill.": "इस बिल में जोड़ने के लिए मेन्यू आइटम चुनें।", "Subtotal": "उप-योग", "Total": "कुल", "Cash": "नकद", "Card": "कार्ड", "Unpaid": "भुगतान बाकी", "Paid": "भुगतान हो गया", "Hold order": "ऑर्डर रोकें", "Clear order": "ऑर्डर साफ़ करें", "Print Bill": "बिल प्रिंट करें", "RESUME": "फिर शुरू करें", "Order ID": "ऑर्डर आईडी", "No orders yet. New orders appear here instantly.": "अभी कोई ऑर्डर नहीं है। नए ऑर्डर यहां तुरंत दिखेंगे।", "Printer Settings": "प्रिंटर सेटिंग", "Copy": "कॉपी करें", "COPY": "कॉपी करें", "CANTEEN CODE": "कैंटीन कोड", "ONLINE ORDERS history": "ऑनलाइन ऑर्डर इतिहास", "OFFLINE POS history": "ऑफ़लाइन POS इतिहास", "Pending sync:": "सिंक बाकी:", "Search POS menu": "POS मेन्यू खोजें", "Counter billing": "काउंटर बिलिंग", "Food categories": "खाने की श्रेणियां", "OFFLINE payment method": "ऑफ़लाइन भुगतान का तरीका", "OFFLINE payment status": "ऑफ़लाइन भुगतान स्थिति", "Customer code access": "ग्राहक कोड से प्रवेश", "Copied": "कॉपी हुआ", "Quick sale using your published canteen menu and current prices.": "प्रकाशित कैंटीन मेन्यू और मौजूदा कीमतों से तेज़ बिलिंग।", "Try another search or category.": "कोई दूसरी खोज या श्रेणी चुनें।", "Add and publish items from the Menu section to use Offline POS.": "ऑफ़लाइन POS के लिए मेन्यू में आइटम जोड़ें और प्रकाशित करें।", "OFFLINE POS bills are saved on this device after print confirmation. Payment status is a manual counter record; it does not alter online orders or payment records.": "प्रिंट की पुष्टि के बाद ऑफ़लाइन POS बिल इस डिवाइस पर सहेजे जाते हैं। भुगतान स्थिति काउंटर रिकॉर्ड है और ऑनलाइन ऑर्डर या भुगतान रिकॉर्ड नहीं बदलती।", "Customers must enter this canteen’s correct seven-character HUNGRY Z Canteen Code to access its menu and place orders here.": "मेन्यू देखने और यहां ऑर्डर करने के लिए ग्राहकों को इस कैंटीन का सही सात-अक्षर वाला HUNGRY Z कैंटीन कोड दर्ज करना होगा।"
  },
  kn: {
    "ONLINE ORDERS": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು", "OFFLINE POS": "ಆಫ್‌ಲೈನ್ POS", "FACULTY EVENTS": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮಗಳು", "CHANGE TEMPLATE": "ಟೆಂಪ್ಲೇಟ್ ಬದಲಿಸಿ", "ANALYTICS": "ವಿಶ್ಲೇಷಣೆ", "ONLINE BUSINESS INSIGHTS": "ಆನ್‌ಲೈನ್ ವ್ಯವಹಾರ ಮಾಹಿತಿ", "Held orders": "ತಡೆಹಿಡಿದ ಆರ್ಡರ್‌ಗಳು", "No held bills on this device.": "ಈ ಸಾಧನದಲ್ಲಿ ತಡೆಹಿಡಿದ ಬಿಲ್‌ಗಳಿಲ್ಲ.", "Current bill": "ಪ್ರಸ್ತುತ ಬಿಲ್", "Selected items": "ಆಯ್ದ ವಸ್ತುಗಳು", "Items in bill": "ಬಿಲ್‌ನಲ್ಲಿರುವ ವಸ್ತುಗಳು", "Search dishes by name or category": "ಹೆಸರು ಅಥವಾ ವರ್ಗದಿಂದ ಆಹಾರ ಹುಡುಕಿ", "No matching dishes": "ಹೊಂದುವ ಆಹಾರ ಸಿಗಲಿಲ್ಲ", "No available menu items": "ಮೆನು ವಸ್ತುಗಳು ಲಭ್ಯವಿಲ್ಲ", "Tap menu items to add them to this bill.": "ಈ ಬಿಲ್‌ಗೆ ಸೇರಿಸಲು ಮೆನು ವಸ್ತುಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ.", "Subtotal": "ಉಪಮೊತ್ತ", "Total": "ಒಟ್ಟು", "Cash": "ನಗದು", "Card": "ಕಾರ್ಡ್", "Unpaid": "ಪಾವತಿಸಿಲ್ಲ", "Paid": "ಪಾವತಿಸಲಾಗಿದೆ", "Hold order": "ಆರ್ಡರ್ ತಡೆಹಿಡಿ", "Clear order": "ಆರ್ಡರ್ ತೆರವುಗೊಳಿಸಿ", "Print Bill": "ಬಿಲ್ ಮುದ್ರಿಸಿ", "RESUME": "ಮತ್ತೆ ಆರಂಭಿಸಿ", "Order ID": "ಆರ್ಡರ್ ಐಡಿ", "No orders yet. New orders appear here instantly.": "ಇನ್ನೂ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ. ಹೊಸ ಆರ್ಡರ್‌ಗಳು ಇಲ್ಲಿ ತಕ್ಷಣ ಕಾಣಿಸುತ್ತವೆ.", "Printer Settings": "ಪ್ರಿಂಟರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳು", "Copy": "ನಕಲಿಸಿ", "COPY": "ನಕಲಿಸಿ", "CANTEEN CODE": "ಕ್ಯಾಂಟೀನ್ ಕೋಡ್", "ONLINE ORDERS history": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್ ಇತಿಹಾಸ", "OFFLINE POS history": "ಆಫ್‌ಲೈನ್ POS ಇತಿಹಾಸ", "Pending sync:": "ಸಿಂಕ್ ಬಾಕಿ:", "Search POS menu": "POS ಮೆನು ಹುಡುಕಿ", "Counter billing": "ಕೌಂಟರ್ ಬಿಲ್ಲಿಂಗ್", "Food categories": "ಆಹಾರ ವರ್ಗಗಳು", "OFFLINE payment method": "ಆಫ್‌ಲೈನ್ ಪಾವತಿ ವಿಧಾನ", "OFFLINE payment status": "ಆಫ್‌ಲೈನ್ ಪಾವತಿ ಸ್ಥಿತಿ", "Customer code access": "ಗ್ರಾಹಕರ ಕೋಡ್ ಪ್ರವೇಶ", "Copied": "ನಕಲಿಸಲಾಗಿದೆ", "Quick sale using your published canteen menu and current prices.": "ಪ್ರಕಟಿತ ಕ್ಯಾಂಟೀನ್ ಮೆನು ಮತ್ತು ಪ್ರಸ್ತುತ ಬೆಲೆಗಳೊಂದಿಗೆ ತ್ವರಿತ ಬಿಲ್ಲಿಂಗ್.", "Try another search or category.": "ಬೇರೆ ಹುಡುಕಾಟ ಅಥವಾ ವರ್ಗ ಪ್ರಯತ್ನಿಸಿ.", "Add and publish items from the Menu section to use Offline POS.": "ಆಫ್‌ಲೈನ್ POS ಬಳಸಲು ಮೆನು ವಿಭಾಗದಲ್ಲಿ ವಸ್ತುಗಳನ್ನು ಸೇರಿಸಿ ಪ್ರಕಟಿಸಿ.", "OFFLINE POS bills are saved on this device after print confirmation. Payment status is a manual counter record; it does not alter online orders or payment records.": "ಮುದ್ರಣ ದೃಢೀಕರಣದ ನಂತರ ಆಫ್‌ಲೈನ್ POS ಬಿಲ್‌ಗಳನ್ನು ಈ ಸಾಧನದಲ್ಲಿ ಉಳಿಸಲಾಗುತ್ತದೆ. ಪಾವತಿ ಸ್ಥಿತಿ ಕೌಂಟರ್ ದಾಖಲೆಯಾಗಿದೆ; ಇದು ಆನ್‌ಲೈನ್ ಆರ್ಡರ್ ಅಥವಾ ಪಾವತಿ ದಾಖಲೆಗಳನ್ನು ಬದಲಾಯಿಸುವುದಿಲ್ಲ.", "Customers must enter this canteen’s correct seven-character HUNGRY Z Canteen Code to access its menu and place orders here.": "ಮೆನು ನೋಡಲು ಮತ್ತು ಇಲ್ಲಿ ಆರ್ಡರ್ ಮಾಡಲು ಗ್ರಾಹಕರು ಈ ಕ್ಯಾಂಟೀನ್‌ನ ಸರಿಯಾದ ಏಳು ಅಕ್ಷರದ HUNGRY Z ಕ್ಯಾಂಟೀನ್ ಕೋಡ್ ನಮೂದಿಸಬೇಕು."
  }
};
const canteenKeyboardTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: { "PHYSICAL KEYBOARD": "फिजिकल कीबोर्ड", "ON-SCREEN KEYBOARD": "स्क्रीन कीबोर्ड", "⌫ BACKSPACE": "⌫ पीछे हटें", Backspace: "बैकस्पेस", "On-screen search keyboard": "स्क्रीन खोज कीबोर्ड", SPACE: "स्पेस", CLEAR: "मिटाएं" },
  kn: { "PHYSICAL KEYBOARD": "ಭೌತಿಕ ಕೀಬೋರ್ಡ್", "ON-SCREEN KEYBOARD": "ಪರದೆ ಕೀಬೋರ್ಡ್", "⌫ BACKSPACE": "⌫ ಅಳಿಸಿ", Backspace: "ಬ್ಯಾಕ್‌ಸ್ಪೇಸ್", "On-screen search keyboard": "ಪರದೆ ಹುಡುಕಾಟ ಕೀಬೋರ್ಡ್", SPACE: "ಸ್ಪೇಸ್", CLEAR: "ಅಳಿಸಿ" },
};
const canteenAvailabilityTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "CANTEEN CODE": "कैंटीन कोड", "Go back": "वापस जाएँ", "Canteen Availability": "कैंटीन उपलब्धता", "Control order availability and set your weekly operating hours.": "ऑर्डर उपलब्धता नियंत्रित करें और साप्ताहिक संचालन समय तय करें।", "OFFLINE BUSINESS INSIGHTS": "ऑफ़लाइन कारोबार की जानकारी", "Quotation sent to Faculty": "संकाय को कोटेशन भेजा गया",
    "OPEN — Accepting Orders": "खुला — ऑर्डर स्वीकार हो रहे हैं", "CLOSED — Not Accepting Orders": "बंद — ऑर्डर स्वीकार नहीं हो रहे", "Canteen availability override": "कैंटीन उपलब्धता नियंत्रण", MENU: "मेन्यू",
    OPEN: "खुला", "CLOSED": "बंद", SCHEDULE: "समय-सारणी", "Accept orders now": "अभी ऑर्डर स्वीकार करें", "Pause orders now": "अभी ऑर्डर रोकें", "Use weekly hours": "साप्ताहिक समय इस्तेमाल करें",
    "Today:": "आज:", "The owner has temporarily closed the canteen.": "मालिक ने कैंटीन अस्थायी रूप से बंद की है।", "Opens next at": "अगली बार खुलेगी:",
    "Weekly operating hours": "साप्ताहिक संचालन समय", "All operating hours use India Standard Time (IST). For overnight hours, split the hours across the two days.": "सभी समय भारतीय मानक समय (IST) के अनुसार हैं। रात भर के समय के लिए घंटे दोनों दिनों में बाँटें।",
    Open: "खुला", open: "खुला", "All day": "पूरा दिन", "all day": "पूरा दिन", Closed: "बंद", From: "से", from: "से", To: "तक", to: "तक", "AM/PM": "AM/PM", "Save hours": "समय सहेजें", "Saving…": "सहेजा जा रहा है…",
    "Scheduled hours are active.": "निर्धारित समय सक्रिय है।", "Manual open status saved.": "मैन्युअल खुला स्थिति सहेजी गई।", "Manual closed status saved.": "मैन्युअल बंद स्थिति सहेजी गई।", "Weekly operating hours saved.": "साप्ताहिक संचालन समय सहेजा गया।", "Could not save availability settings.": "उपलब्धता सेटिंग सहेजी नहीं जा सकी।",
    public: "सार्वजनिक", private: "निजी", maintenance: "रखरखाव", COPY: "कॉपी", COPIED: "कॉपी हो गया", "Closed today": "आज बंद", "Open all day": "पूरा दिन खुला", Breakfast: "नाश्ता", Lunch: "दोपहर का भोजन", Dinner: "रात का भोजन", Meals: "भोजन", Snacks: "स्नैक्स", Beverages: "पेय पदार्थ", Drinks: "पेय", Desserts: "मिठाइयाँ", "South Indian": "दक्षिण भारतीय", "North Indian": "उत्तर भारतीय", "Fast Food": "फास्ट फ़ूड", Bakery: "बेकरी",
    Monday: "सोमवार", Tuesday: "मंगलवार", Wednesday: "बुधवार", Thursday: "गुरुवार", Friday: "शुक्रवार", Saturday: "शनिवार", Sunday: "रविवार",
  },
  kn: {
    "CANTEEN CODE": "ಕ್ಯಾಂಟೀನ್ ಕೋಡ್", "Go back": "ಹಿಂದೆ ಹೋಗಿ", "Canteen Availability": "ಕ್ಯಾಂಟೀನ್ ಲಭ್ಯತೆ", "Control order availability and set your weekly operating hours.": "ಆರ್ಡರ್ ಲಭ್ಯತೆಯನ್ನು ನಿಯಂತ್ರಿಸಿ ಮತ್ತು ವಾರದ ಕಾರ್ಯಾಚರಣೆ ಸಮಯವನ್ನು ಹೊಂದಿಸಿ.", "OFFLINE BUSINESS INSIGHTS": "ಆಫ್‌ಲೈನ್ ವ್ಯವಹಾರ ಮಾಹಿತಿ", "Quotation sent to Faculty": "ಅಧ್ಯಾಪಕರಿಗೆ ಉಲ್ಲೇಖ ಕಳುಹಿಸಲಾಗಿದೆ",
    "OPEN — Accepting Orders": "ತೆರೆದಿದೆ — ಆರ್ಡರ್‌ಗಳನ್ನು ಸ್ವೀಕರಿಸಲಾಗುತ್ತಿದೆ", "CLOSED — Not Accepting Orders": "ಮುಚ್ಚಲಾಗಿದೆ — ಆರ್ಡರ್‌ಗಳನ್ನು ಸ್ವೀಕರಿಸುತ್ತಿಲ್ಲ", "Canteen availability override": "ಕ್ಯಾಂಟೀನ್ ಲಭ್ಯತೆ ನಿಯಂತ್ರಣ", MENU: "ಮೆನು",
    OPEN: "ತೆರೆದಿದೆ", CLOSED: "ಮುಚ್ಚಲಾಗಿದೆ", SCHEDULE: "ವಾರದ ವೇಳಾಪಟ್ಟಿ", "Accept orders now": "ಈಗ ಆರ್ಡರ್ ಸ್ವೀಕರಿಸಿ", "Pause orders now": "ಈಗ ಆರ್ಡರ್ ನಿಲ್ಲಿಸಿ", "Use weekly hours": "ವಾರದ ಸಮಯ ಬಳಸಿ",
    "Today:": "ಇಂದು:", "The owner has temporarily closed the canteen.": "ಮಾಲೀಕರು ಕ್ಯಾಂಟೀನ್ ಅನ್ನು ತಾತ್ಕಾಲಿಕವಾಗಿ ಮುಚ್ಚಿದ್ದಾರೆ.", "Opens next at": "ಮುಂದೆ ತೆರೆಯುವ ಸಮಯ:",
    "Weekly operating hours": "ವಾರದ ಕಾರ್ಯಾಚರಣೆ ಸಮಯ", "All operating hours use India Standard Time (IST). For overnight hours, split the hours across the two days.": "ಎಲ್ಲಾ ಸಮಯಗಳು ಭಾರತೀಯ ಪ್ರಮಾಣಿತ ಸಮಯದ (IST) ಪ್ರಕಾರವಾಗಿವೆ. ರಾತ್ರಿ ದಾಟುವ ಸಮಯಕ್ಕೆ ಗಂಟೆಗಳನ್ನು ಎರಡು ದಿನಗಳಲ್ಲಿ ಹಂಚಿ.",
    Open: "ತೆರೆದಿದೆ", open: "ತೆರೆದಿದೆ", "All day": "ಪೂರ್ಣ ದಿನ", "all day": "ಪೂರ್ಣ ದಿನ", Closed: "ಮುಚ್ಚಲಾಗಿದೆ", From: "ಇಂದ", from: "ಇಂದ", To: "ವರೆಗೆ", to: "ವರೆಗೆ", "AM/PM": "AM/PM", "Save hours": "ಸಮಯ ಉಳಿಸಿ", "Saving…": "ಉಳಿಸಲಾಗುತ್ತಿದೆ…",
    "Scheduled hours are active.": "ನಿಗದಿತ ಸಮಯ ಸಕ್ರಿಯವಾಗಿದೆ.", "Manual open status saved.": "ಹಸ್ತಚಾಲಿತ ತೆರೆದ ಸ್ಥಿತಿ ಉಳಿಸಲಾಗಿದೆ.", "Manual closed status saved.": "ಹಸ್ತಚಾಲಿತ ಮುಚ್ಚಿದ ಸ್ಥಿತಿ ಉಳಿಸಲಾಗಿದೆ.", "Weekly operating hours saved.": "ವಾರದ ಕಾರ್ಯಾಚರಣೆ ಸಮಯ ಉಳಿಸಲಾಗಿದೆ.", "Could not save availability settings.": "ಲಭ್ಯತೆ ಸೆಟ್ಟಿಂಗ್‌ಗಳನ್ನು ಉಳಿಸಲಾಗಲಿಲ್ಲ.",
    public: "ಸಾರ್ವಜನಿಕ", private: "ಖಾಸಗಿ", maintenance: "ನಿರ್ವಹಣೆ", COPY: "ನಕಲಿಸಿ", COPIED: "ನಕಲಿಸಲಾಗಿದೆ", "Closed today": "ಇಂದು ಮುಚ್ಚಲಾಗಿದೆ", "Open all day": "ಪೂರ್ಣ ದಿನ ತೆರೆದಿದೆ", Breakfast: "ಉಪಾಹಾರ", Lunch: "ಮಧ್ಯಾಹ್ನದ ಊಟ", Dinner: "ರಾತ್ರಿಯ ಊಟ", Meals: "ಊಟ", Snacks: "ತಿಂಡಿಗಳು", Beverages: "ಪಾನೀಯಗಳು", Drinks: "ಪಾನೀಯಗಳು", Desserts: "ಸಿಹಿತಿಂಡಿಗಳು", "South Indian": "ದಕ್ಷಿಣ ಭಾರತೀಯ", "North Indian": "ಉತ್ತರ ಭಾರತೀಯ", "Fast Food": "ಫಾಸ್ಟ್ ಫುಡ್", Bakery: "ಬೇಕರಿ",
    Monday: "ಸೋಮವಾರ", Tuesday: "ಮಂಗಳವಾರ", Wednesday: "ಬುಧವಾರ", Thursday: "ಗುರುವಾರ", Friday: "ಶುಕ್ರವಾರ", Saturday: "ಶನಿವಾರ", Sunday: "ಭಾನುವಾರ",
  },
};
const canteenOperationsTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Offline counter bill": "ऑफ़लाइन काउंटर बिल", "Counter billing ·": "काउंटर बिलिंग ·", "Offline POS": "ऑफ़लाइन POS", "POS keyboard input mode": "POS कीबोर्ड इनपुट मोड", "Clear search": "खोज साफ़ करें", "Current counter bill": "मौजूदा काउंटर बिल", UPI: "UPI", "OFFLINE POS transaction": "ऑफ़लाइन POS लेनदेन", "waiting to sync to Supabase.": "Supabase से सिंक होने की प्रतीक्षा में।", "Saved bills stay on this device until resumed.": "सहेजे गए बिल फिर से शुरू होने तक इस डिवाइस पर रहते हैं।", "Payment method": "भुगतान का तरीका", "Payment status": "भुगतान स्थिति", "Total amount": "कुल राशि", "each ·": "प्रति ·", "m": "मिनट",
    "Order Time": "ऑर्डर का समय", "Counter Name": "काउंटर का नाम", "Order Type": "ऑर्डर का प्रकार", "Payment Method": "भुगतान का तरीका", "Payment Status": "भुगतान की स्थिति", "FOOD ITEMS": "खाने की चीज़ें", Discount: "छूट", "THANK YOU · HUNGRY Z": "धन्यवाद · HUNGRY Z", "BILL PRINTED ✓": "बिल प्रिंट हुआ ✓", REPRINT: "फिर से प्रिंट करें", "PRINT BILL": "बिल प्रिंट करें", "Save Printer Preferences": "प्रिंटर प्राथमिकताएँ सहेजें", "Print Test Receipt": "टेस्ट रसीद प्रिंट करें", "Receipt paper width": "रसीद पेपर की चौड़ाई",
    "Canteen dashboard sections": "कैंटीन डैशबोर्ड अनुभाग", "Select analytics mode": "एनालिटिक्स मोड चुनें", "Separate reports": "अलग-अलग रिपोर्ट", "Choose one sales channel to view its statistics and order history.": "आँकड़े और ऑर्डर इतिहास देखने के लिए एक बिक्री चैनल चुनें।", "Canteen owner support and legal information": "कैंटीन मालिक सहायता और कानूनी जानकारी", "Owner Help & Legal": "मालिक सहायता और कानूनी जानकारी", "For order, payment and canteen operations support.": "ऑर्डर, भुगतान और कैंटीन संचालन सहायता के लिए।", "Payment support:": "भुगतान सहायता:", ". Include the Order ID and payment reference.": ". ऑर्डर ID और भुगतान संदर्भ शामिल करें।", "Banner preview size": "बैनर पूर्वावलोकन आकार", "Banner image zoom": "बैनर छवि ज़ूम", "HUNGRY Z SUPPORT": "HUNGRY Z सहायता", "Your request was emailed to": "आपका अनुरोध ईमेल किया गया:", "We could not send your confirmation email. Your support request was delivered.": "पुष्टिकरण ईमेल नहीं भेजा जा सका। आपका सहायता अनुरोध पहुँच गया है।", "For payment issues, include your Order ID and payment reference in any follow-up. Never email passwords, OTPs or full card details.": "भुगतान समस्या के लिए आगे के संदेश में ऑर्डर ID और भुगतान संदर्भ दें। पासवर्ड, OTP या पूरे कार्ड विवरण ईमेल न करें।", "(optional; recommended for order or payment issues)": "(वैकल्पिक; ऑर्डर या भुगतान समस्या के लिए सुझाया गया)", "Submit emails this request directly to": "सबमिट करने पर यह अनुरोध सीधे ईमेल होगा:", "and sends a confirmation when your email address is available. Never include passwords, OTPs or full card details.": "और ईमेल उपलब्ध होने पर पुष्टि भेजी जाएगी। पासवर्ड, OTP या पूरे कार्ड विवरण शामिल न करें।", "HUNGRY Z · Legal": "HUNGRY Z · कानूनी जानकारी", "Last updated: November 5, 2026": "अंतिम अपडेट: 5 नवंबर, 2026",
    "Canteen dashboard isn't connected yet": "कैंटीन डैशबोर्ड अभी कनेक्ट नहीं है", "Could not load your dashboard": "आपका डैशबोर्ड लोड नहीं हो सका", "Register your canteen": "अपनी कैंटीन पंजीकृत करें", "Student Home Banner": "छात्र होम बैनर", "Customize the banner students see on this canteen's Home page.": "इस कैंटीन के होम पेज पर छात्रों को दिखने वाला बैनर अनुकूलित करें।", "Banner image (JPG, PNG, WebP, or AVIF; max 8 MB)": "बैनर छवि (JPG, PNG, WebP या AVIF; अधिकतम 8 MB)", "Choose canteen banner image": "कैंटीन बैनर छवि चुनें", "Heading (optional)": "शीर्षक (वैकल्पिक)", "Description (optional)": "विवरण (वैकल्पिक)",
    "No queues. Save food.": "कतारों से बचें। खाना बचाएँ।", "NO QUEUES. SAVE FOOD.": "कतारों से बचें। खाना बचाएँ।", "SMART CAMPUS FOOD ORDERING": "स्मार्ट कैंपस फ़ूड ऑर्डरिंग", "TEST RECEIPT — NOT A REAL ORDER": "टेस्ट रसीद — वास्तविक ऑर्डर नहीं", "HUNGRY Z home": "HUNGRY Z मुखपृष्ठ", "HUNGRY Z receipt": "HUNGRY Z रसीद", "HUNGRY Z official logo": "HUNGRY Z आधिकारिक लोगो", "HUNGRY Z Canteen Dashboard": "HUNGRY Z कैंटीन डैशबोर्ड", "Copy HUNGRY Z Canteen Code": "HUNGRY Z कैंटीन कोड कॉपी करें", "Owner Help &amp; Legal": "मालिक सहायता और कानूनी जानकारी", "Choose your installed Epson printer in the browser print dialog. Automatic uses the paper size selected by that printer driver; browser pages cannot read printer capabilities directly. If the driver does not provide the expected width, select 58mm or 80mm and match the driver paper setting. Windows Epson drivers and supported ESC/POS printers use the standard print interface.": "ब्राउज़र प्रिंट संवाद में अपना इंस्टॉल किया हुआ Epson प्रिंटर चुनें। Automatic प्रिंटर ड्राइवर में चुने गए पेपर आकार का उपयोग करता है; ब्राउज़र प्रिंटर की सुविधाएँ सीधे नहीं पढ़ सकता। यदि ड्राइवर अपेक्षित चौड़ाई नहीं देता है, तो 58mm या 80mm चुनें और ड्राइवर का पेपर सेट करें। Windows Epson ड्राइवर और समर्थित ESC/POS प्रिंटर मानक प्रिंट इंटरफ़ेस का उपयोग करते हैं।",
  },
  kn: {
    "Offline counter bill": "ಆಫ್‌ಲೈನ್ ಕೌಂಟರ್ ಬಿಲ್", "Counter billing ·": "ಕೌಂಟರ್ ಬಿಲ್ಲಿಂಗ್ ·", "Offline POS": "ಆಫ್‌ಲೈನ್ POS", "POS keyboard input mode": "POS ಕೀಬೋರ್ಡ್ ಇನ್‌ಪುಟ್ ವಿಧಾನ", "Clear search": "ಹುಡುಕಾಟ ತೆರವುಗೊಳಿಸಿ", "Current counter bill": "ಪ್ರಸ್ತುತ ಕೌಂಟರ್ ಬಿಲ್", UPI: "UPI", "OFFLINE POS transaction": "ಆಫ್‌ಲೈನ್ POS ವ್ಯವಹಾರ", "waiting to sync to Supabase.": "Supabase ಗೆ ಸಿಂಕ್ ಆಗಲು ಕಾಯುತ್ತಿದೆ.", "Saved bills stay on this device until resumed.": "ಉಳಿಸಿದ ಬಿಲ್‌ಗಳು ಮತ್ತೆ ಆರಂಭಿಸುವವರೆಗೆ ಈ ಸಾಧನದಲ್ಲಿರುತ್ತವೆ.", "Payment method": "ಪಾವತಿ ವಿಧಾನ", "Payment status": "ಪಾವತಿ ಸ್ಥಿತಿ", "Total amount": "ಒಟ್ಟು ಮೊತ್ತ", "each ·": "ಪ್ರತಿ ·", "m": "ನಿಮಿಷ",
    "Order Time": "ಆರ್ಡರ್ ಸಮಯ", "Counter Name": "ಕೌಂಟರ್ ಹೆಸರು", "Order Type": "ಆರ್ಡರ್ ಪ್ರಕಾರ", "Payment Method": "ಪಾವತಿ ವಿಧಾನ", "Payment Status": "ಪಾವತಿ ಸ್ಥಿತಿ", "FOOD ITEMS": "ಆಹಾರ ಪದಾರ್ಥಗಳು", Discount: "ರಿಯಾಯಿತಿ", "THANK YOU · HUNGRY Z": "ಧನ್ಯವಾದಗಳು · HUNGRY Z", "BILL PRINTED ✓": "ಬಿಲ್ ಮುದ್ರಿಸಲಾಗಿದೆ ✓", REPRINT: "ಮತ್ತೆ ಮುದ್ರಿಸಿ", "PRINT BILL": "ಬಿಲ್ ಮುದ್ರಿಸಿ", "Save Printer Preferences": "ಪ್ರಿಂಟರ್ ಆದ್ಯತೆಗಳನ್ನು ಉಳಿಸಿ", "Print Test Receipt": "ಪರೀಕ್ಷಾ ರಸೀದಿ ಮುದ್ರಿಸಿ", "Receipt paper width": "ರಸೀದಿ ಕಾಗದದ ಅಗಲ",
    "Canteen dashboard sections": "ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ವಿಭಾಗಗಳು", "Select analytics mode": "ವಿಶ್ಲೇಷಣೆ ವಿಧಾನ ಆಯ್ಕೆಮಾಡಿ", "Separate reports": "ಪ್ರತ್ಯೇಕ ವರದಿಗಳು", "Choose one sales channel to view its statistics and order history.": "ಅಂಕಿಅಂಶಗಳು ಮತ್ತು ಆರ್ಡರ್ ಇತಿಹಾಸ ನೋಡಲು ಒಂದು ಮಾರಾಟ ಮಾರ್ಗವನ್ನು ಆಯ್ಕೆಮಾಡಿ.", "Canteen owner support and legal information": "ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರ ಸಹಾಯ ಮತ್ತು ಕಾನೂನು ಮಾಹಿತಿ", "Owner Help & Legal": "ಮಾಲೀಕರ ಸಹಾಯ ಮತ್ತು ಕಾನೂನು ಮಾಹಿತಿ", "For order, payment and canteen operations support.": "ಆರ್ಡರ್, ಪಾವತಿ ಮತ್ತು ಕ್ಯಾಂಟೀನ್ ಕಾರ್ಯಾಚರಣೆ ಸಹಾಯಕ್ಕಾಗಿ.", "Payment support:": "ಪಾವತಿ ಸಹಾಯ:", ". Include the Order ID and payment reference.": ". ಆರ್ಡರ್ ID ಮತ್ತು ಪಾವತಿ ಉಲ್ಲೇಖವನ್ನು ಸೇರಿಸಿ.", "Banner preview size": "ಬ್ಯಾನರ್ ಪೂರ್ವವೀಕ್ಷಣೆ ಗಾತ್ರ", "Banner image zoom": "ಬ್ಯಾನರ್ ಚಿತ್ರ ಜೂಮ್", "HUNGRY Z SUPPORT": "HUNGRY Z ಸಹಾಯ", "Your request was emailed to": "ನಿಮ್ಮ ವಿನಂತಿ ಇಮೇಲ್ ಮಾಡಲಾಗಿದೆ:", "We could not send your confirmation email. Your support request was delivered.": "ದೃಢೀಕರಣ ಇಮೇಲ್ ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ. ನಿಮ್ಮ ಸಹಾಯ ವಿನಂತಿ ತಲುಪಿಸಲಾಗಿದೆ.", "For payment issues, include your Order ID and payment reference in any follow-up. Never email passwords, OTPs or full card details.": "ಪಾವತಿ ಸಮಸ್ಯೆಗಳಿಗೆ ಮುಂದಿನ ಸಂದೇಶದಲ್ಲಿ ಆರ್ಡರ್ ID ಮತ್ತು ಪಾವತಿ ಉಲ್ಲೇಖ ಸೇರಿಸಿ. ಪಾಸ್‌ವರ್ಡ್, OTP ಅಥವಾ ಪೂರ್ಣ ಕಾರ್ಡ್ ವಿವರಗಳನ್ನು ಇಮೇಲ್ ಮಾಡಬೇಡಿ.", "(optional; recommended for order or payment issues)": "(ಐಚ್ಛಿಕ; ಆರ್ಡರ್ ಅಥವಾ ಪಾವತಿ ಸಮಸ್ಯೆಗಳಿಗೆ ಶಿಫಾರಸು)", "Submit emails this request directly to": "ಸಲ್ಲಿಸಿದಾಗ ಈ ವಿನಂತಿಯನ್ನು ನೇರವಾಗಿ ಇಮೇಲ್ ಮಾಡಲಾಗುತ್ತದೆ:", "and sends a confirmation when your email address is available. Never include passwords, OTPs or full card details.": "ಮತ್ತು ಇಮೇಲ್ ವಿಳಾಸ ಲಭ್ಯವಿದ್ದರೆ ದೃಢೀಕರಣ ಕಳುಹಿಸುತ್ತದೆ. ಪಾಸ್‌ವರ್ಡ್, OTP ಅಥವಾ ಪೂರ್ಣ ಕಾರ್ಡ್ ವಿವರ ಸೇರಿಸಬೇಡಿ.", "HUNGRY Z · Legal": "HUNGRY Z · ಕಾನೂನು ಮಾಹಿತಿ", "Last updated: November 5, 2026": "ಕೊನೆಯ ನವೀಕರಣ: 2026 ನವೆಂಬರ್ 5",
    "Canteen dashboard isn't connected yet": "ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಇನ್ನೂ ಸಂಪರ್ಕಗೊಂಡಿಲ್ಲ", "Could not load your dashboard": "ನಿಮ್ಮ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಲೋಡ್ ಆಗಲಿಲ್ಲ", "Register your canteen": "ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ನೋಂದಾಯಿಸಿ", "Student Home Banner": "ವಿದ್ಯಾರ್ಥಿ ಮುಖಪುಟ ಬ್ಯಾನರ್", "Customize the banner students see on this canteen's Home page.": "ಈ ಕ್ಯಾಂಟೀನ್ ಮುಖಪುಟದಲ್ಲಿ ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಕಾಣುವ ಬ್ಯಾನರ್ ಅನ್ನು ಹೊಂದಿಸಿ.", "Banner image (JPG, PNG, WebP, or AVIF; max 8 MB)": "ಬ್ಯಾನರ್ ಚಿತ್ರ (JPG, PNG, WebP ಅಥವಾ AVIF; ಗರಿಷ್ಠ 8 MB)", "Choose canteen banner image": "ಕ್ಯಾಂಟೀನ್ ಬ್ಯಾನರ್ ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ", "Heading (optional)": "ಶೀರ್ಷಿಕೆ (ಐಚ್ಛಿಕ)", "Description (optional)": "ವಿವರಣೆ (ಐಚ್ಛಿಕ)",
    "NO QUEUES. SAVE FOOD.": "ಸರತಿ ಬೇಡ. ಆಹಾರ ಉಳಿಸಿ.", "SMART CAMPUS FOOD ORDERING": "ಸ್ಮಾರ್ಟ್ ಕ್ಯಾಂಪಸ್ ಆಹಾರ ಆರ್ಡರಿಂಗ್", "TEST RECEIPT — NOT A REAL ORDER": "ಪರೀಕ್ಷಾ ರಸೀದಿ — ನಿಜವಾದ ಆರ್ಡರ್ ಅಲ್ಲ", "HUNGRY Z home": "HUNGRY Z ಮುಖಪುಟ", "HUNGRY Z receipt": "HUNGRY Z ರಸೀದಿ", "HUNGRY Z official logo": "HUNGRY Z ಅಧಿಕೃತ ಲೋಗೋ", "HUNGRY Z Canteen Dashboard": "HUNGRY Z ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", "Copy HUNGRY Z Canteen Code": "HUNGRY Z ಕ್ಯಾಂಟೀನ್ ಕೋಡ್ ನಕಲಿಸಿ", "Owner Help & Legal": "ಮಾಲೀಕರ ಸಹಾಯ ಮತ್ತು ಕಾನೂನು ಮಾಹಿತಿ", "Owner Help &amp; Legal": "ಮಾಲೀಕರ ಸಹಾಯ ಮತ್ತು ಕಾನೂನು ಮಾಹಿತಿ", "Choose your installed Epson printer in the browser print dialog. Automatic uses the paper size selected by that printer driver; browser pages cannot read printer capabilities directly. If the driver does not provide the expected width, select 58mm or 80mm and match the driver paper setting. Windows Epson drivers and supported ESC/POS printers use the standard print interface.": "ಬ್ರೌಸರ್ ಮುದ್ರಣ ಸಂವಾದದಲ್ಲಿ ಸ್ಥಾಪಿಸಿದ Epson ಪ್ರಿಂಟರ್ ಆಯ್ಕೆಮಾಡಿ. Automatic ಪ್ರಿಂಟರ್ ಡ್ರೈವರ್ ಆಯ್ಕೆ ಮಾಡಿದ ಕಾಗದದ ಗಾತ್ರವನ್ನು ಬಳಸುತ್ತದೆ; ಬ್ರೌಸರ್ ಪ್ರಿಂಟರ್ ಸಾಮರ್ಥ್ಯಗಳನ್ನು ನೇರವಾಗಿ ಓದಲಾಗುವುದಿಲ್ಲ. ಡ್ರೈವರ್ ನಿರೀಕ್ಷಿತ ಅಗಲ ನೀಡದಿದ್ದರೆ, 58mm ಅಥವಾ 80mm ಆಯ್ಕೆಮಾಡಿ ಮತ್ತು ಡ್ರೈವರ್‌ನ ಕಾಗದದ ಸೆಟ್ಟಿಂಗ್ ಹೊಂದಿಸಿ. Windows Epson ಡ್ರೈವರ್‌ಗಳು ಮತ್ತು ಬೆಂಬಲಿತ ESC/POS ಪ್ರಿಂಟರ್‌ಗಳು ಪ್ರಮಾಣಿತ ಮುದ್ರಣ ಇಂಟರ್ಫೇಸ್ ಬಳಸುತ್ತವೆ.",
  },
};
const canteenFoodNameTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: { WADA: "वड़ा", "MASALA DOSA": "मसाला डोसा", Wada: "वड़ा", "Masala Dosa": "मसाला डोसा" },
  kn: { WADA: "ವಡೆ", "MASALA DOSA": "ಮಸಾಲೆ ದೋಸೆ", Wada: "ವಡೆ", "Masala Dosa": "ಮಸಾಲೆ ದೋಸೆ" },
};
const canteenAnalyticsTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "No orders in this period.": "इस अवधि में कोई ऑर्डर नहीं है।", "ONLINE revenue bars and ONLINE order trend line": "ऑनलाइन राजस्व बार और ऑनलाइन ऑर्डर ट्रेंड लाइन", orders: "ऑर्डर", "ONLINE revenue (bars) · ONLINE orders (line)": "ऑनलाइन राजस्व (बार) · ऑनलाइन ऑर्डर (रेखा)", "Loading canteen analytics…": "कैंटीन एनालिटिक्स लोड हो रहा है…", "Could not load analytics:": "एनालिटिक्स लोड नहीं हो सका:", "Canteen analytics": "कैंटीन एनालिटिक्स", "ONLINE Analytics": "ऑनलाइन एनालिटिक्स", "ONLINE orders for": "ऑनलाइन ऑर्डर:", ". ONLINE revenue includes paid orders only.": ". ऑनलाइन राजस्व में केवल भुगतान किए गए ऑर्डर शामिल हैं।", "Download Report": "रिपोर्ट डाउनलोड करें", "Download Excel (.xlsx)": "Excel डाउनलोड करें (.xlsx)", "Download PDF (.pdf)": "PDF डाउनलोड करें (.pdf)", "Analytics date filters": "एनालिटिक्स तारीख फ़िल्टर", "No sales for this period yet": "इस अवधि में अभी बिक्री नहीं हुई", "Try a wider date range. New orders update this dashboard automatically.": "तारीख की बड़ी सीमा चुनें। नए ऑर्डर डैशबोर्ड को अपने आप अपडेट करते हैं।", "ONLINE Revenue & Orders": "ऑनलाइन राजस्व और ऑर्डर", "Grouped by selected interval": "चुनी हुई अवधि के अनुसार", "ONLINE Revenue by Category": "श्रेणी के अनुसार ऑनलाइन राजस्व", "· Revenue uses current menu categories.": "· राजस्व में मौजूदा मेन्यू श्रेणियाँ इस्तेमाल होती हैं।", "No paid food sales in this period.": "इस अवधि में भोजन की कोई भुगतान वाली बिक्री नहीं हुई।", "ONLINE Peak Ordering Hours": "ऑनलाइन ऑर्डर के व्यस्ततम घंटे", "Local time · excludes cancelled and failed orders": "स्थानीय समय · रद्द और विफल ऑर्डर शामिल नहीं", "Orders by hour of day": "दिन के घंटे के अनुसार ऑर्डर", "ONLINE Payment Breakdown": "ऑनलाइन भुगतान विवरण", "Paid, unpaid/pending and failed orders": "भुगतान किए गए, बकाया/लंबित और विफल ऑर्डर", "No payment records for this period.": "इस अवधि के लिए भुगतान रिकॉर्ड नहीं हैं।", "ONLINE This Month Revenue": "इस महीने का ऑनलाइन राजस्व", "ONLINE Previous Month (same period)": "पिछले महीने का ऑनलाइन राजस्व (समान अवधि)", "ONLINE Revenue Growth": "ऑनलाइन राजस्व वृद्धि", "Like-for-like month-to-date paid orders. No reliable preparation completion timestamp is recorded for average prep time.": "इस महीने की समान अवधि के भुगतान वाले ऑर्डरों की तुलना। औसत तैयारी समय के लिए विश्वसनीय पूर्णता समय दर्ज नहीं है।", sold: "बिके", "No paid item sales in the selected period.": "चुनी हुई अवधि में किसी आइटम की भुगतान वाली बिक्री नहीं हुई।", "ONLINE Food Item Sales": "ऑनलाइन खाद्य आइटम बिक्री", "Quantities and revenue from paid orders in the selected period": "चुनी हुई अवधि के भुगतान वाले ऑर्डरों की मात्रा और राजस्व", "Search food items": "खाद्य आइटम खोजें", Item: "आइटम", Category: "श्रेणी", Quantity: "मात्रा", Revenue: "राजस्व", "No matching food items.": "कोई मिलता-जुलता खाद्य आइटम नहीं।", "ONLINE Items with Zero Sales": "बिना बिक्री वाले ऑनलाइन आइटम", "Menu items with no paid quantity in this period": "इस अवधि में बिना भुगतान वाली मात्रा के मेन्यू आइटम", "ONLINE · Total orders": "ऑनलाइन · कुल ऑर्डर", "ONLINE · Revenue": "ऑनलाइन · राजस्व", "ONLINE · Today's orders": "ऑनलाइन · आज के ऑर्डर", "ONLINE · Today's revenue": "ऑनलाइन · आज का राजस्व", "ONLINE · Average order value": "ऑनलाइन · औसत ऑर्डर राशि", "ONLINE · Completed orders": "ऑनलाइन · पूरे हुए ऑर्डर", "ONLINE · Cancelled orders": "ऑनलाइन · रद्द ऑर्डर", "ONLINE · Pending orders": "ऑनलाइन · लंबित ऑर्डर", "OFFLINE · Bill count": "ऑफ़लाइन · बिल संख्या", "OFFLINE · Billed sales": "ऑफ़लाइन · बिल बिक्री", "OFFLINE · Collected revenue": "ऑफ़लाइन · जमा राजस्व", "OFFLINE · Outstanding": "ऑफ़लाइन · बकाया", OFFLINE: "ऑफ़लाइन", "OFFLINE unpaid bills": "ऑफ़लाइन बिना भुगतान वाले बिल", "OFFLINE total": "ऑफ़लाइन कुल", "OFFLINE amount due": "ऑफ़लाइन बकाया राशि", "OFFLINE collected": "ऑफ़लाइन जमा राशि",
    "OFFLINE POS analytics": "ऑफ़लाइन POS एनालिटिक्स", "OFFLINE POS REPORT": "ऑफ़लाइन POS रिपोर्ट", OFFLINE: "ऑफ़लाइन", "Counter analytics": "काउंटर एनालिटिक्स", "Only confirmed OFFLINE POS bills from this browser are shown. Paid bills count as collected revenue; unpaid bills remain outstanding.": "इस ब्राउज़र के केवल पुष्ट ऑफ़लाइन POS बिल दिखाए जाते हैं। भुगतान वाले बिल जमा राजस्व हैं; बिना भुगतान वाले बिल बकाया रहते हैं।", "Export OFFLINE report": "ऑफ़लाइन रिपोर्ट निर्यात करें", "OFFLINE payment statistics": "ऑफ़लाइन भुगतान आँकड़े", "· paid": "· भुगतान हुआ", "bills ·": "बिल ·", "OFFLINE unpaid bills": "ऑफ़लाइन बकाया बिल", due: "बकाया", "OFFLINE bill history": "ऑफ़लाइन बिल इतिहास", "OFFLINE total": "ऑफ़लाइन कुल", "OFFLINE amount due": "ऑफ़लाइन बकाया राशि", "OFFLINE collected": "ऑफ़लाइन जमा", "No confirmed OFFLINE POS bills": "कोई पुष्ट ऑफ़लाइन POS बिल नहीं", "Confirmed counter bills will appear here. These records stay in this browser.": "पुष्ट काउंटर बिल यहाँ दिखेंगे। ये रिकॉर्ड इसी ब्राउज़र में रहते हैं।",
  },
  kn: {
    "No orders in this period.": "ಈ ಅವಧಿಯಲ್ಲಿ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ.", "ONLINE revenue bars and ONLINE order trend line": "ಆನ್‌ಲೈನ್ ಆದಾಯ ಬಾರ್‌ಗಳು ಮತ್ತು ಆರ್ಡರ್ ಟ್ರೆಂಡ್ ರೇಖೆ", orders: "ಆರ್ಡರ್‌ಗಳು", "ONLINE revenue (bars) · ONLINE orders (line)": "ಆನ್‌ಲೈನ್ ಆದಾಯ (ಬಾರ್‌ಗಳು) · ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು (ರೇಖೆ)", "Loading canteen analytics…": "ಕ್ಯಾಂಟೀನ್ ವಿಶ್ಲೇಷಣೆ ಲೋಡ್ ಆಗುತ್ತಿದೆ…", "Could not load analytics:": "ವಿಶ್ಲೇಷಣೆ ಲೋಡ್ ಆಗಲಿಲ್ಲ:", "Canteen analytics": "ಕ್ಯಾಂಟೀನ್ ವಿಶ್ಲೇಷಣೆ", "ONLINE Analytics": "ಆನ್‌ಲೈನ್ ವಿಶ್ಲೇಷಣೆ", "ONLINE orders for": "ಇದಕ್ಕಾಗಿ ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು:", ". ONLINE revenue includes paid orders only.": ". ಆನ್‌ಲೈನ್ ಆದಾಯದಲ್ಲಿ ಪಾವತಿಸಿದ ಆರ್ಡರ್‌ಗಳು ಮಾತ್ರ ಸೇರಿವೆ.", "Download Report": "ವರದಿ ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ", "Download Excel (.xlsx)": "Excel ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ (.xlsx)", "Download PDF (.pdf)": "PDF ಡೌನ್‌ಲೋಡ್ ಮಾಡಿ (.pdf)", "Analytics date filters": "ವಿಶ್ಲೇಷಣೆ ದಿನಾಂಕ ಫಿಲ್ಟರ್‌ಗಳು", "No sales for this period yet": "ಈ ಅವಧಿಯಲ್ಲಿ ಇನ್ನೂ ಮಾರಾಟವಿಲ್ಲ", "Try a wider date range. New orders update this dashboard automatically.": "ದೊಡ್ಡ ದಿನಾಂಕ ವ್ಯಾಪ್ತಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ. ಹೊಸ ಆರ್ಡರ್‌ಗಳು ಈ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಅನ್ನು ಸ್ವಯಂಚಾಲಿತವಾಗಿ ನವೀಕರಿಸುತ್ತವೆ.", "ONLINE Revenue & Orders": "ಆನ್‌ಲೈನ್ ಆದಾಯ ಮತ್ತು ಆರ್ಡರ್‌ಗಳು", "Grouped by selected interval": "ಆಯ್ದ ಅವಧಿಯ ಪ್ರಕಾರ ಗುಂಪು ಮಾಡಲಾಗಿದೆ", "ONLINE Revenue by Category": "ವರ್ಗದ ಪ್ರಕಾರ ಆನ್‌ಲೈನ್ ಆದಾಯ", "· Revenue uses current menu categories.": "· ಆದಾಯದಲ್ಲಿ ಪ್ರಸ್ತುತ ಮೆನು ವರ್ಗಗಳನ್ನು ಬಳಸಲಾಗಿದೆ.", "No paid food sales in this period.": "ಈ ಅವಧಿಯಲ್ಲಿ ಪಾವತಿಸಿದ ಆಹಾರ ಮಾರಾಟವಿಲ್ಲ.", "ONLINE Peak Ordering Hours": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳ ಗರಿಷ್ಠ ಸಮಯ", "Local time · excludes cancelled and failed orders": "ಸ್ಥಳೀಯ ಸಮಯ · ರದ್ದಾದ ಮತ್ತು ವಿಫಲವಾದ ಆರ್ಡರ್‌ಗಳನ್ನು ಹೊರತುಪಡಿಸಲಾಗಿದೆ", "Orders by hour of day": "ದಿನದ ಗಂಟೆಯ ಪ್ರಕಾರ ಆರ್ಡರ್‌ಗಳು", "ONLINE Payment Breakdown": "ಆನ್‌ಲೈನ್ ಪಾವತಿ ವಿವರ", "Paid, unpaid/pending and failed orders": "ಪಾವತಿಸಿದ, ಪಾವತಿಸದ/ಬಾಕಿ ಮತ್ತು ವಿಫಲವಾದ ಆರ್ಡರ್‌ಗಳು", "No payment records for this period.": "ಈ ಅವಧಿಗೆ ಪಾವತಿ ದಾಖಲೆಗಳಿಲ್ಲ.", "ONLINE This Month Revenue": "ಈ ತಿಂಗಳ ಆನ್‌ಲೈನ್ ಆದಾಯ", "ONLINE Previous Month (same period)": "ಹಿಂದಿನ ತಿಂಗಳ ಆನ್‌ಲೈನ್ ಆದಾಯ (ಅದೇ ಅವಧಿ)", "ONLINE Revenue Growth": "ಆನ್‌ಲೈನ್ ಆದಾಯ ಬೆಳವಣಿಗೆ", "Like-for-like month-to-date paid orders. No reliable preparation completion timestamp is recorded for average prep time.": "ಈ ತಿಂಗಳ ಸಮಾನ ಅವಧಿಯ ಪಾವತಿಸಿದ ಆರ್ಡರ್‌ಗಳ ಹೋಲಿಕೆ. ಸರಾಸರಿ ತಯಾರಿ ಸಮಯಕ್ಕೆ ವಿಶ್ವಾಸಾರ್ಹ ಪೂರ್ಣಗೊಳಿಸುವ ಸಮಯ ದಾಖಲಾಗಿಲ್ಲ.", sold: "ಮಾರಾಟವಾಗಿದೆ", "No paid item sales in the selected period.": "ಆಯ್ದ ಅವಧಿಯಲ್ಲಿ ಪಾವತಿಸಿದ ಐಟಂ ಮಾರಾಟವಿಲ್ಲ.", "ONLINE Food Item Sales": "ಆನ್‌ಲೈನ್ ಆಹಾರ ಐಟಂ ಮಾರಾಟ", "Quantities and revenue from paid orders in the selected period": "ಆಯ್ದ ಅವಧಿಯ ಪಾವತಿಸಿದ ಆರ್ಡರ್‌ಗಳ ಪ್ರಮಾಣ ಮತ್ತು ಆದಾಯ", "Search food items": "ಆಹಾರ ಐಟಂಗಳನ್ನು ಹುಡುಕಿ", Item: "ಐಟಂ", Category: "ವರ್ಗ", Quantity: "ಪ್ರಮಾಣ", Revenue: "ಆದಾಯ", "No matching food items.": "ಹೊಂದುವ ಆಹಾರ ಐಟಂಗಳಿಲ್ಲ.", "ONLINE Items with Zero Sales": "ಮಾರಾಟವಿಲ್ಲದ ಆನ್‌ಲೈನ್ ಐಟಂಗಳು", "Menu items with no paid quantity in this period": "ಈ ಅವಧಿಯಲ್ಲಿ ಪಾವತಿಸಿದ ಪ್ರಮಾಣವಿಲ್ಲದ ಮೆನು ಐಟಂಗಳು", "ONLINE · Total orders": "ಆನ್‌ಲೈನ್ · ಒಟ್ಟು ಆರ್ಡರ್‌ಗಳು", "ONLINE · Revenue": "ಆನ್‌ಲೈನ್ · ಆದಾಯ", "ONLINE · Today's orders": "ಆನ್‌ಲೈನ್ · ಇಂದಿನ ಆರ್ಡರ್‌ಗಳು", "ONLINE · Today's revenue": "ಆನ್‌ಲೈನ್ · ಇಂದಿನ ಆದಾಯ", "ONLINE · Average order value": "ಆನ್‌ಲೈನ್ · ಸರಾಸರಿ ಆರ್ಡರ್ ಮೊತ್ತ", "ONLINE · Completed orders": "ಆನ್‌ಲೈನ್ · ಪೂರ್ಣಗೊಂಡ ಆರ್ಡರ್‌ಗಳು", "ONLINE · Cancelled orders": "ಆನ್‌ಲೈನ್ · ರದ್ದಾದ ಆರ್ಡರ್‌ಗಳು", "ONLINE · Pending orders": "ಆನ್‌ಲೈನ್ · ಬಾಕಿ ಆರ್ಡರ್‌ಗಳು", "OFFLINE · Bill count": "ಆಫ್‌ಲೈನ್ · ಬಿಲ್‌ಗಳ ಸಂಖ್ಯೆ", "OFFLINE · Billed sales": "ಆಫ್‌ಲೈನ್ · ಬಿಲ್ ಮಾರಾಟ", "OFFLINE · Collected revenue": "ಆಫ್‌ಲೈನ್ · ಸಂಗ್ರಹಿಸಿದ ಆದಾಯ", "OFFLINE · Outstanding": "ಆಫ್‌ಲೈನ್ · ಬಾಕಿ", OFFLINE: "ಆಫ್‌ಲೈನ್", "OFFLINE unpaid bills": "ಪಾವತಿಸದ ಆಫ್‌ಲೈನ್ ಬಿಲ್‌ಗಳು", "OFFLINE total": "ಆಫ್‌ಲೈನ್ ಒಟ್ಟು", "OFFLINE amount due": "ಆಫ್‌ಲೈನ್ ಬಾಕಿ ಮೊತ್ತ", "OFFLINE collected": "ಆಫ್‌ಲೈನ್ ಸಂಗ್ರಹಿಸಿದ ಮೊತ್ತ",
    "OFFLINE POS analytics": "ಆಫ್‌ಲೈನ್ POS ವಿಶ್ಲೇಷಣೆ", "OFFLINE POS REPORT": "ಆಫ್‌ಲೈನ್ POS ವರದಿ", OFFLINE: "ಆಫ್‌ಲೈನ್", "Counter analytics": "ಕೌಂಟರ್ ವಿಶ್ಲೇಷಣೆ", "Only confirmed OFFLINE POS bills from this browser are shown. Paid bills count as collected revenue; unpaid bills remain outstanding.": "ಈ ಬ್ರೌಸರ್‌ನ ದೃಢೀಕರಿಸಿದ ಆಫ್‌ಲೈನ್ POS ಬಿಲ್‌ಗಳನ್ನು ಮಾತ್ರ ತೋರಿಸಲಾಗುತ್ತದೆ. ಪಾವತಿಸಿದ ಬಿಲ್‌ಗಳು ಸಂಗ್ರಹಿತ ಆದಾಯ; ಪಾವತಿಸದ ಬಿಲ್‌ಗಳು ಬಾಕಿಯಾಗಿರುತ್ತವೆ.", "Export OFFLINE report": "ಆಫ್‌ಲೈನ್ ವರದಿ ರಫ್ತು ಮಾಡಿ", "OFFLINE payment statistics": "ಆಫ್‌ಲೈನ್ ಪಾವತಿ ಅಂಕಿಅಂಶಗಳು", "· paid": "· ಪಾವತಿಸಲಾಗಿದೆ", "bills ·": "ಬಿಲ್‌ಗಳು ·", "OFFLINE unpaid bills": "ಆಫ್‌ಲೈನ್ ಪಾವತಿಸದ ಬಿಲ್‌ಗಳು", due: "ಬಾಕಿ", "OFFLINE bill history": "ಆಫ್‌ಲೈನ್ ಬಿಲ್ ಇತಿಹಾಸ", "OFFLINE total": "ಆಫ್‌ಲೈನ್ ಒಟ್ಟು", "OFFLINE amount due": "ಆಫ್‌ಲೈನ್ ಬಾಕಿ ಮೊತ್ತ", "OFFLINE collected": "ಆಫ್‌ಲೈನ್ ಸಂಗ್ರಹಿತ", "No confirmed OFFLINE POS bills": "ದೃಢೀಕರಿಸಿದ ಆಫ್‌ಲೈನ್ POS ಬಿಲ್‌ಗಳಿಲ್ಲ", "Confirmed counter bills will appear here. These records stay in this browser.": "ದೃಢೀಕರಿಸಿದ ಕೌಂಟರ್ ಬಿಲ್‌ಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ. ಈ ದಾಖಲೆಗಳು ಈ ಬ್ರೌಸರ್‌ನಲ್ಲೇ ಇರುತ್ತವೆ.",
  },
};
const userDashboardRedesignTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Welcome back": "फिर से स्वागत है", "Open now": "अभी खुला", "Closed now": "अभी बंद", Categories: "श्रेणियां", "See all": "सभी देखें", "Order now": "अभी ऑर्डर करें", dish: "व्यंजन", dishes: "व्यंजन", Details: "विवरण", Search: "खोजें", Orders: "ऑर्डर", You: "आप", Events: "कार्यक्रम", "Veg only": "केवल शाकाहारी", "Search dishes": "व्यंजन खोजें", "No dishes found": "कोई व्यंजन नहीं मिला", "Try another search or choose a different category.": "कोई दूसरी खोज करें या अलग श्रेणी चुनें।", item: "आइटम", items: "आइटम", "Help & Legal": "सहायता और कानूनी", "Feedback & Report": "फ़ीडबैक और रिपोर्ट", "Terms & Conditions": "नियम और शर्तें", "Main navigation": "मुख्य नेविगेशन",
  },
  kn: {
    "Welcome back": "ಮರಳಿ ಸ್ವಾಗತ", "Open now": "ಈಗ ತೆರೆದಿದೆ", "Closed now": "ಈಗ ಮುಚ್ಚಿದೆ", Categories: "ವರ್ಗಗಳು", "See all": "ಎಲ್ಲವನ್ನೂ ನೋಡಿ", "Order now": "ಈಗ ಆರ್ಡರ್ ಮಾಡಿ", dish: "ತಿನಿಸು", dishes: "ತಿನಿಸುಗಳು", Details: "ವಿವರಗಳು", Search: "ಹುಡುಕಿ", Orders: "ಆರ್ಡರ್‌ಗಳು", You: "ನೀವು", Events: "ಕಾರ್ಯಕ್ರಮಗಳು", "Veg only": "ಸಸ್ಯಾಹಾರ ಮಾತ್ರ", "Search dishes": "ತಿನಿಸುಗಳನ್ನು ಹುಡುಕಿ", "No dishes found": "ಯಾವುದೇ ತಿನಿಸು ಸಿಗಲಿಲ್ಲ", "Try another search or choose a different category.": "ಬೇರೆ ಹುಡುಕಾಟ ಮಾಡಿ ಅಥವಾ ಬೇರೆ ವರ್ಗ ಆರಿಸಿ.", item: "ವಸ್ತು", items: "ವಸ್ತುಗಳು", "Help & Legal": "ಸಹಾಯ ಮತ್ತು ಕಾನೂನು", "Feedback & Report": "ಪ್ರತಿಕ್ರಿಯೆ ಮತ್ತು ವರದಿ", "Terms & Conditions": "ನಿಯಮಗಳು ಮತ್ತು ಷರತ್ತುಗಳು", "Main navigation": "ಮುಖ್ಯ ನ್ಯಾವಿಗೇಶನ್",
  },
};
const dictionaries: Record<DashboardLanguage, Record<string, string>> = { en: {}, hi: { ...hi, ...hiExtra, ...scannerAndStatusTranslations.hi, ...studentDashboardTranslations.hi, ...scannerProductTranslations.hi, ...authTranslations.hi, ...canteenPOSTranslations.hi, ...canteenKeyboardTranslations.hi, ...canteenAvailabilityTranslations.hi, ...canteenOperationsTranslations.hi, ...canteenFoodNameTranslations.hi, ...canteenAnalyticsTranslations.hi, ...userDashboardRedesignTranslations.hi }, kn: { ...kn, ...knExtra, ...scannerAndStatusTranslations.kn, ...studentDashboardTranslations.kn, ...scannerProductTranslations.kn, ...authTranslations.kn, ...canteenPOSTranslations.kn, ...canteenKeyboardTranslations.kn, ...canteenAvailabilityTranslations.kn, ...canteenOperationsTranslations.kn, ...canteenFoodNameTranslations.kn, ...canteenAnalyticsTranslations.kn, ...userDashboardRedesignTranslations.kn } };

Object.assign(dictionaries.hi, {
  "Dashboard": "डैशबोर्ड", "Settings": "सेटिंग्स", "Help & Support": "सहायता और समर्थन", "Active canteen": "सक्रिय कैंटीन", "CANTEEN": "कैंटीन", "Canteen dashboard navigation": "कैंटीन डैशबोर्ड नेविगेशन", "Dashboard overview": "डैशबोर्ड सारांश",
  "Recent Online Orders": "हाल के ऑनलाइन ऑर्डर", "View all": "सभी देखें", "No online orders yet.": "अभी तक कोई ऑनलाइन ऑर्डर नहीं है।", "New customer orders will appear here.": "ग्राहकों के नए ऑर्डर यहाँ दिखाई देंगे।",
  "Online Orders · Last 7 Days": "ऑनलाइन ऑर्डर · पिछले 7 दिन", "Daily orders from the latest 100 loaded online orders.": "हाल ही में लोड किए गए 100 ऑनलाइन ऑर्डर से दैनिक संख्या।", "Online order counts by day over the last seven days": "पिछले सात दिनों के दैनिक ऑनलाइन ऑर्डर", "SHARE CANTEEN CODE": "कैंटीन कोड साझा करें", "Canteen status": "कैंटीन की स्थिति", "Service at a glance": "सेवा की एक झलक", "Accepting orders": "ऑर्डर स्वीकार हो रहे हैं", "Orders paused": "ऑर्डर रुके हुए हैं", "Maintenance mode": "रखरखाव मोड", "Following weekly operating hours": "साप्ताहिक संचालन समय के अनुसार", "Canteen marked closed": "कैंटीन बंद के रूप में सेट है", "Open until changed": "बदलाव होने तक खुला", "Manage": "प्रबंधित करें", "held": "रोककर रखे गए", "pending sync": "सिंक होना बाकी", "Open POS": "POS खोलें", "Share canteen code": "कैंटीन कोड साझा करें", "Copy": "कॉपी करें", "Copied": "कॉपी किया गया",
  "ONLINE ACTIVE ORDERS": "सक्रिय ऑनलाइन ऑर्डर", "OFFLINE POS BILLS": "ऑफलाइन POS बिल", "ONLINE COLLECTED REVENUE (LOADED ORDERS)": "ऑनलाइन प्राप्त राशि (लोड किए गए ऑर्डर)", "OFFLINE COLLECTED REVENUE": "ऑफलाइन प्राप्त राशि", "ONLINE": "ऑनलाइन",
});
Object.assign(dictionaries.kn, {
  "Dashboard": "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್", "Settings": "ಸೆಟ್ಟಿಂಗ್‌ಗಳು", "Help & Support": "ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ", "Active canteen": "ಸಕ್ರಿಯ ಕ್ಯಾಂಟೀನ್", "CANTEEN": "ಕ್ಯಾಂಟೀನ್", "Canteen dashboard navigation": "ಕ್ಯಾಂಟೀನ್ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ನ್ಯಾವಿಗೇಶನ್", "Dashboard overview": "ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಸಾರಾಂಶ",
  "Recent Online Orders": "ಇತ್ತೀಚಿನ ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು", "View all": "ಎಲ್ಲವನ್ನೂ ನೋಡಿ", "No online orders yet.": "ಇನ್ನೂ ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ.", "New customer orders will appear here.": "ಗ್ರಾಹಕರ ಹೊಸ ಆರ್ಡರ್‌ಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.",
  "Online Orders · Last 7 Days": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು · ಕಳೆದ 7 ದಿನಗಳು", "Daily orders from the latest 100 loaded online orders.": "ಇತ್ತೀಚೆಗೆ ಲೋಡ್ ಮಾಡಿದ 100 ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳ ದೈನಂದಿನ ಸಂಖ್ಯೆ.", "Online order counts by day over the last seven days": "ಕಳೆದ ಏಳು ದಿನಗಳ ದಿನವಾರು ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು", "SHARE CANTEEN CODE": "ಕ್ಯಾಂಟೀನ್ ಕೋಡ್ ಹಂಚಿಕೊಳ್ಳಿ", "Canteen status": "ಕ್ಯಾಂಟೀನ್ ಸ್ಥಿತಿ", "Service at a glance": "ಸೇವೆಯ ಸಂಕ್ಷಿಪ್ತ ನೋಟ", "Accepting orders": "ಆರ್ಡರ್‌ಗಳನ್ನು ಸ್ವೀಕರಿಸಲಾಗುತ್ತಿದೆ", "Orders paused": "ಆರ್ಡರ್‌ಗಳನ್ನು ವಿರಾಮಗೊಳಿಸಲಾಗಿದೆ", "Maintenance mode": "ನಿರ್ವಹಣೆ ಮೋಡ್", "Following weekly operating hours": "ವಾರದ ಕಾರ್ಯಾಚರಣಾ ಸಮಯದಂತೆ", "Canteen marked closed": "ಕ್ಯಾಂಟೀನ್ ಮುಚ್ಚಲಾಗಿದೆ", "Open until changed": "ಬದಲಾಯಿಸುವವರೆಗೆ ತೆರೆಯಲಾಗಿದೆ", "Manage": "ನಿರ್ವಹಿಸಿ", "held": "ತಡೆಹಿಡಿದಿವೆ", "pending sync": "ಸಿಂಕ್ ಬಾಕಿಯಿದೆ", "Open POS": "POS ತೆರೆಯಿರಿ", "Share canteen code": "ಕ್ಯಾಂಟೀನ್ ಕೋಡ್ ಹಂಚಿಕೊಳ್ಳಿ", "Copy": "ನಕಲಿಸಿ", "Copied": "ನಕಲಿಸಲಾಗಿದೆ",
  "ONLINE ACTIVE ORDERS": "ಸಕ್ರಿಯ ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು", "OFFLINE POS BILLS": "ಆಫ್‌ಲೈನ್ POS ಬಿಲ್‌ಗಳು", "ONLINE COLLECTED REVENUE (LOADED ORDERS)": "ಆನ್‌ಲೈನ್ ಸ್ವೀಕೃತ ಆದಾಯ (ಲೋಡ್ ಮಾಡಿದ ಆರ್ಡರ್‌ಗಳು)", "OFFLINE COLLECTED REVENUE": "ಆಫ್‌ಲೈನ್ ಸ್ವೀಕೃತ ಆದಾಯ", "ONLINE": "ಆನ್‌ಲೈನ್",
});
Object.assign(dictionaries.hi, {
  "OFFLINE POS BILLS - TODAY": "आज के ऑफलाइन POS बिल", "ONLINE REVENUE - TODAY": "आज का ऑनलाइन राजस्व", "OFFLINE REVENUE - TODAY": "आज का ऑफलाइन राजस्व", "ONLINE SALES": "ऑनलाइन बिक्री", "Today's Sales": "आज की बिक्री", "ONLINE - TODAY": "ऑनलाइन - आज", "Online collected sales by time today": "आज समय के अनुसार ऑनलाइन प्राप्त बिक्री", "Online sales are loading.": "ऑनलाइन बिक्री लोड हो रही है।", "Could not load online sales.": "ऑनलाइन बिक्री लोड नहीं हो सकी।",
});
Object.assign(dictionaries.kn, {
  "OFFLINE POS BILLS - TODAY": "ಇಂದಿನ ಆಫ್‌ಲೈನ್ POS ಬಿಲ್‌ಗಳು", "ONLINE REVENUE - TODAY": "ಇಂದಿನ ಆನ್‌ಲೈನ್ ಆದಾಯ", "OFFLINE REVENUE - TODAY": "ಇಂದಿನ ಆಫ್‌ಲೈನ್ ಆದಾಯ", "ONLINE SALES": "ಆನ್‌ಲೈನ್ ಮಾರಾಟ", "Today's Sales": "ಇಂದಿನ ಮಾರಾಟ", "ONLINE - TODAY": "ಆನ್‌ಲೈನ್ - ಇಂದು", "Online collected sales by time today": "ಇಂದು ಸಮಯಾನುಸಾರ ಆನ್‌ಲೈನ್ ಸ್ವೀಕೃತ ಮಾರಾಟ", "Online sales are loading.": "ಆನ್‌ಲೈನ್ ಮಾರಾಟ ಲೋಡ್ ಆಗುತ್ತಿದೆ.", "Could not load online sales.": "ಆನ್‌ಲೈನ್ ಮಾರಾಟವನ್ನು ಲೋಡ್ ಮಾಡಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.",
});

// Keep the full canteen owner workspace usable in Hindi and Kannada, including
// order search, receipt settings, account controls and accessible labels.
Object.assign(dictionaries.hi, {
  "Return to owner login": "मालिक लॉगिन पर लौटें", "Hide keypad": "कीपैड छिपाएँ", "Hide Keypad": "कीपैड छिपाएँ",
  "Help & Support": "सहायता और समर्थन", "Help &amp; Support": "सहायता और समर्थन", "ONLINE ORDERS · TODAY": "आज के ऑनलाइन ऑर्डर",
  "PAID ONLINE REVENUE · TODAY": "आज का भुगतान किया गया ऑनलाइन राजस्व", "RECEIPT SETUP": "रसीद सेटअप", "Close Printer Settings": "प्रिंटर सेटिंग बंद करें",
  "Online Orders": "ऑनलाइन ऑर्डर", "Manage incoming orders, track preparation, and mark them ready for pickup.": "आए हुए ऑर्डर संभालें, तैयारी देखें और ऑर्डर को पिकअप के लिए तैयार चिह्नित करें।",
  "Order totals by status": "स्थिति के अनुसार ऑर्डर की संख्या", "Filter online orders": "ऑनलाइन ऑर्डर फ़िल्टर करें", "Search by order ID or customer": "ऑर्डर आईडी या ग्राहक से खोजें",
  "Search Order ID, Customer...": "ऑर्डर आईडी या ग्राहक खोजें...", "Clear order search": "ऑर्डर खोज साफ़ करें", "On-screen order search keyboard": "ऑर्डर खोजने का ऑन-स्क्रीन कीबोर्ड",
  "Shift letter case": "अक्षरों का केस बदलें", "No matching orders.": "कोई मिलता-जुलता ऑर्डर नहीं मिला।", "Try another status or search term.": "दूसरी स्थिति या खोज शब्द आज़माएँ।",
  "Online order list": "ऑनलाइन ऑर्डर सूची", "Select order": "ऑर्डर चुनें", Type: "प्रकार", Amount: "राशि", Status: "स्थिति", Time: "समय",
  Showing: "दिखाए जा रहे हैं", "Order list updates automatically": "ऑर्डर सूची अपने-आप अपडेट होती है", "Close order details": "ऑर्डर विवरण बंद करें",
  "Order time": "ऑर्डर का समय", "Food Items (": "खाने के आइटम (", each: "प्रति आइटम", "Total Amount": "कुल राशि",
  "BILL PRINTED": "बिल प्रिंट हुआ", "Reprint Bill": "बिल दोबारा प्रिंट करें", "Cancel Order": "ऑर्डर रद्द करें",
  "ACCOUNT &amp; OPERATIONS": "खाता और संचालन", "ACCOUNT & OPERATIONS": "खाता और संचालन", "Canteen Settings": "कैंटीन सेटिंग",
  "Manage service hours, receipt printing, and your canteen details.": "सेवा के समय, रसीद प्रिंटिंग और कैंटीन का विवरण प्रबंधित करें।",
  "Canteen profile": "कैंटीन प्रोफ़ाइल", PROFILE: "प्रोफ़ाइल", "Canteen code": "कैंटीन कोड", "Listing visibility": "सूची में दिखाई देना", "Account status": "खाते की स्थिति",
  "STUDENT STORE FRONT": "छात्रों के लिए कैंटीन पेज", "Set the image and message students see when they open this canteen.": "कैंटीन खोलने पर छात्रों को दिखने वाली तस्वीर और संदेश सेट करें।",
  "Banner image": "बैनर तस्वीर", "JPG, PNG, WebP, or AVIF · Max 8 MB": "JPG, PNG, WebP या AVIF · अधिकतम 8 MB", "Banner heading": "बैनर शीर्षक",
  Optional: "वैकल्पिक", "Browse campus food.": "कैंपस का खाना देखें।", "Student banner live preview": "छात्र बैनर का लाइव पूर्वावलोकन",
  "LIVE PREVIEW": "लाइव पूर्वावलोकन", "Student dashboard banner": "छात्र डैशबोर्ड बैनर", "Preview each size before saving": "सहेजने से पहले हर आकार देखें",
  "Your existing banner will stay live until you save these changes.": "इन बदलावों को सहेजने तक मौजूदा बैनर दिखाई देता रहेगा।",
  "Today's online, offline, and total revenue": "आज का ऑनलाइन, ऑफलाइन और कुल राजस्व", "ONLINE REVENUE · TODAY": "आज का ऑनलाइन राजस्व",
  "Paid online orders": "भुगतान किए गए ऑनलाइन ऑर्डर", "OFFLINE REVENUE · TODAY": "आज का ऑफलाइन राजस्व",
  "Paid POS bills on this device": "इस डिवाइस पर भुगतान किए गए POS बिल", "TOTAL REVENUE · TODAY": "आज का कुल राजस्व",
  "Online plus offline collected sales": "ऑनलाइन और ऑफलाइन से प्राप्त कुल बिक्री",
  "Drag the image to reposition": "तस्वीर को खींचकर जगह बदलें", "Image zoom": "तस्वीर ज़ूम",
  "Last updated: November 19, 2026": "अंतिम अपडेट: 19 नवंबर 2026",
});
Object.assign(dictionaries.kn, {
  "Return to owner login": "ಮಾಲೀಕರ ಲಾಗಿನ್‌ಗೆ ಹಿಂತಿರುಗಿ", "Hide keypad": "ಕೀಪ್ಯಾಡ್ ಮರೆಮಾಡಿ", "Hide Keypad": "ಕೀಪ್ಯಾಡ್ ಮರೆಮಾಡಿ",
  "Help & Support": "ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ", "Help &amp; Support": "ಸಹಾಯ ಮತ್ತು ಬೆಂಬಲ", "ONLINE ORDERS · TODAY": "ಇಂದಿನ ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು",
  "PAID ONLINE REVENUE · TODAY": "ಇಂದಿನ ಪಾವತಿಯಾದ ಆನ್‌ಲೈನ್ ಆದಾಯ", "RECEIPT SETUP": "ರಸೀದಿ ಸೆಟಪ್", "Close Printer Settings": "ಪ್ರಿಂಟರ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳನ್ನು ಮುಚ್ಚಿ",
  "Online Orders": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು", "Manage incoming orders, track preparation, and mark them ready for pickup.": "ಬರುವ ಆರ್ಡರ್‌ಗಳನ್ನು ನಿರ್ವಹಿಸಿ, ತಯಾರಿಯನ್ನು ಗಮನಿಸಿ ಮತ್ತು ಪಿಕಪ್‌ಗೆ ಸಿದ್ಧವೆಂದು ಗುರುತಿಸಿ.",
  "Order totals by status": "ಸ್ಥಿತಿಯ ಪ್ರಕಾರ ಆರ್ಡರ್‌ಗಳ ಸಂಖ್ಯೆ", "Filter online orders": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳನ್ನು ಫಿಲ್ಟರ್ ಮಾಡಿ", "Search by order ID or customer": "ಆರ್ಡರ್ ಐಡಿ ಅಥವಾ ಗ್ರಾಹಕರಿಂದ ಹುಡುಕಿ",
  "Search Order ID, Customer...": "ಆರ್ಡರ್ ಐಡಿ ಅಥವಾ ಗ್ರಾಹಕರನ್ನು ಹುಡುಕಿ...", "Clear order search": "ಆರ್ಡರ್ ಹುಡುಕಾಟ ತೆರವುಗೊಳಿಸಿ", "On-screen order search keyboard": "ಆನ್‌ಸ್ಕ್ರೀನ್ ಆರ್ಡರ್ ಹುಡುಕಾಟ ಕೀಬೋರ್ಡ್",
  "Shift letter case": "ಅಕ್ಷರಗಳ ಕೇಸ್ ಬದಲಿಸಿ", "No matching orders.": "ಹೊಂದುವ ಆರ್ಡರ್‌ಗಳಿಲ್ಲ.", "Try another status or search term.": "ಬೇರೆ ಸ್ಥಿತಿ ಅಥವಾ ಹುಡುಕಾಟ ಪದ ಪ್ರಯತ್ನಿಸಿ.",
  "Online order list": "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್ ಪಟ್ಟಿ", "Select order": "ಆರ್ಡರ್ ಆಯ್ಕೆಮಾಡಿ", Type: "ಪ್ರಕಾರ", Amount: "ಮೊತ್ತ", Status: "ಸ್ಥಿತಿ", Time: "ಸಮಯ",
  Showing: "ತೋರಿಸಲಾಗುತ್ತಿದೆ", "Order list updates automatically": "ಆರ್ಡರ್ ಪಟ್ಟಿ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ನವೀಕರಿಸುತ್ತದೆ", "Close order details": "ಆರ್ಡರ್ ವಿವರಗಳನ್ನು ಮುಚ್ಚಿ",
  "Order time": "ಆರ್ಡರ್ ಸಮಯ", "Food Items (": "ಆಹಾರ ಪದಾರ್ಥಗಳು (", each: "ಪ್ರತಿ", "Total Amount": "ಒಟ್ಟು ಮೊತ್ತ",
  "BILL PRINTED": "ಬಿಲ್ ಮುದ್ರಿಸಲಾಗಿದೆ", "Reprint Bill": "ಬಿಲ್ ಮರುಮುದ್ರಿಸಿ", "Cancel Order": "ಆರ್ಡರ್ ರದ್ದುಮಾಡಿ",
  "ACCOUNT &amp; OPERATIONS": "ಖಾತೆ ಮತ್ತು ಕಾರ್ಯಾಚರಣೆಗಳು", "ACCOUNT & OPERATIONS": "ಖಾತೆ ಮತ್ತು ಕಾರ್ಯಾಚರಣೆಗಳು", "Canteen Settings": "ಕ್ಯಾಂಟೀನ್ ಸೆಟ್ಟಿಂಗ್‌ಗಳು",
  "Manage service hours, receipt printing, and your canteen details.": "ಸೇವಾ ಸಮಯ, ರಸೀದಿ ಮುದ್ರಣ ಮತ್ತು ಕ್ಯಾಂಟೀನ್ ವಿವರಗಳನ್ನು ನಿರ್ವಹಿಸಿ.",
  "Canteen profile": "ಕ್ಯಾಂಟೀನ್ ಪ್ರೊಫೈಲ್", PROFILE: "ಪ್ರೊಫೈಲ್", "Canteen code": "ಕ್ಯಾಂಟೀನ್ ಕೋಡ್", "Listing visibility": "ಪಟ್ಟಿಯಲ್ಲಿ ಕಾಣಿಸುವಿಕೆ", "Account status": "ಖಾತೆಯ ಸ್ಥಿತಿ",
  "STUDENT STORE FRONT": "ವಿದ್ಯಾರ್ಥಿಗಳ ಕ್ಯಾಂಟೀನ್ ಪುಟ", "Set the image and message students see when they open this canteen.": "ವಿದ್ಯಾರ್ಥಿಗಳು ಕ್ಯಾಂಟೀನ್ ತೆರೆದಾಗ ಕಾಣುವ ಚಿತ್ರ ಮತ್ತು ಸಂದೇಶವನ್ನು ಹೊಂದಿಸಿ.",
  "Banner image": "ಬ್ಯಾನರ್ ಚಿತ್ರ", "JPG, PNG, WebP, or AVIF · Max 8 MB": "JPG, PNG, WebP ಅಥವಾ AVIF · ಗರಿಷ್ಠ 8 MB", "Banner heading": "ಬ್ಯಾನರ್ ಶೀರ್ಷಿಕೆ",
  Optional: "ಐಚ್ಛಿಕ", "Browse campus food.": "ಕ್ಯಾಂಪಸ್ ಆಹಾರವನ್ನು ನೋಡಿ.", "Student banner live preview": "ವಿದ್ಯಾರ್ಥಿ ಬ್ಯಾನರ್ ನೇರ ಪೂರ್ವವೀಕ್ಷಣೆ",
  "LIVE PREVIEW": "ನೇರ ಪೂರ್ವವೀಕ್ಷಣೆ", "Student dashboard banner": "ವಿದ್ಯಾರ್ಥಿ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಬ್ಯಾನರ್", "Preview each size before saving": "ಉಳಿಸುವ ಮೊದಲು ಪ್ರತಿ ಗಾತ್ರವನ್ನು ಪೂರ್ವವೀಕ್ಷಿಸಿ",
  "Your existing banner will stay live until you save these changes.": "ಈ ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸುವವರೆಗೆ ಈಗಿನ ಬ್ಯಾನರ್ ಕಾಣಿಸುತ್ತದೆ.",
  "Today's online, offline, and total revenue": "ಇಂದಿನ ಆನ್‌ಲೈನ್, ಆಫ್‌ಲೈನ್ ಮತ್ತು ಒಟ್ಟು ಆದಾಯ", "ONLINE REVENUE · TODAY": "ಇಂದಿನ ಆನ್‌ಲೈನ್ ಆದಾಯ",
  "Paid online orders": "ಪಾವತಿಯಾದ ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು", "OFFLINE REVENUE · TODAY": "ಇಂದಿನ ಆಫ್‌ಲೈನ್ ಆದಾಯ",
  "Paid POS bills on this device": "ಈ ಸಾಧನದಲ್ಲಿ ಪಾವತಿಯಾದ POS ಬಿಲ್‌ಗಳು", "TOTAL REVENUE · TODAY": "ಇಂದಿನ ಒಟ್ಟು ಆದಾಯ",
  "Online plus offline collected sales": "ಆನ್‌ಲೈನ್ ಮತ್ತು ಆಫ್‌ಲೈನ್‌ನ ಒಟ್ಟು ಸ್ವೀಕೃತ ಮಾರಾಟ",
  "Drag the image to reposition": "ಚಿತ್ರವನ್ನು ಎಳೆದು ಸ್ಥಾನ ಬದಲಿಸಿ", "Image zoom": "ಚಿತ್ರ ಜೂಮ್",
  "Last updated: November 19, 2026": "ಕೊನೆಯ ನವೀಕರಣ: 19 ನವೆಂಬರ್ 2026",
});
Object.assign(dictionaries.hi, {
  ORGANIZE: "आयोजन", "Plan an event": "कार्यक्रम की योजना बनाएँ", "Send your event details and food needs to the canteen. You can review its reply and manage tokens here.": "कार्यक्रम का विवरण और भोजन की ज़रूरतें कैंटीन को भेजें। जवाब देखें और यहाँ टोकन संभालें।",
  "Create an event request": "कार्यक्रम अनुरोध बनाएँ", "1 · Event details": "1 · कार्यक्रम का विवरण", "ABOUT YOUR EVENT (OPTIONAL)": "कार्यक्रम के बारे में (वैकल्पिक)",
  "What is the event for? Add any details the canteen should know.": "कार्यक्रम किस बारे में है? कैंटीन के लिए ज़रूरी विवरण जोड़ें।", "About your event (optional)": "कार्यक्रम के बारे में (वैकल्पिक)",
  "Fixed display size: 16:10 landscape · 1200 × 750 px recommended. Images are cropped to this frame.": "तय प्रदर्शन आकार: 16:10 लैंडस्केप · 1200 × 750 px सुझाया गया है। तस्वीरें इसी फ़्रेम में काटी जाएँगी।",
  "Event image preview frame": "कार्यक्रम तस्वीर पूर्वावलोकन फ़्रेम", "Your event image preview · 16:10": "कार्यक्रम तस्वीर का पूर्वावलोकन · 16:10",
  "3 · Create a 7-digit event access code": "3 · 7-अंकों का कार्यक्रम प्रवेश कोड बनाएँ", "Share this code with attendees. They will use it to view the published event and request a token.": "यह कोड प्रतिभागियों को दें। वे प्रकाशित कार्यक्रम देखने और टोकन माँगने के लिए इसका उपयोग करेंगे।",
  "Choose food": "भोजन चुनें", "Loading your event requests…": "आपके कार्यक्रम अनुरोध लोड हो रहे हैं…", "Your event requests will appear here": "आपके कार्यक्रम अनुरोध यहाँ दिखाई देंगे",
  "After you send a request, use this space to review the canteen's response, quotation and event progress.": "अनुरोध भेजने के बाद कैंटीन का जवाब, कोटेशन और कार्यक्रम की प्रगति यहाँ देखें।",
  "TRACK PROGRESS": "प्रगति देखें", "Your event requests": "आपके कार्यक्रम अनुरोध", "Each card shows the canteen's latest response, quotation, participant tokens and next steps.": "हर कार्ड में कैंटीन का नया जवाब, कोटेशन, प्रतिभागी टोकन और अगले चरण दिखते हैं।",
  "Faculty food request and estimated budget": "संकाय भोजन अनुरोध और अनुमानित बजट", "Event statistics": "कार्यक्रम आँकड़े",
});
Object.assign(dictionaries.kn, {
  ORGANIZE: "ಆಯೋಜಿಸಿ", "Plan an event": "ಕಾರ್ಯಕ್ರಮ ಯೋಜಿಸಿ", "Send your event details and food needs to the canteen. You can review its reply and manage tokens here.": "ಕಾರ್ಯಕ್ರಮದ ವಿವರ ಮತ್ತು ಆಹಾರದ ಅಗತ್ಯಗಳನ್ನು ಕ್ಯಾಂಟೀನ್‌ಗೆ ಕಳುಹಿಸಿ. ಉತ್ತರ ನೋಡಿ ಮತ್ತು ಟೋಕನ್‌ಗಳನ್ನು ಇಲ್ಲಿ ನಿರ್ವಹಿಸಿ.",
  "Create an event request": "ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿ ರಚಿಸಿ", "1 · Event details": "1 · ಕಾರ್ಯಕ್ರಮದ ವಿವರ", "ABOUT YOUR EVENT (OPTIONAL)": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ಬಗ್ಗೆ (ಐಚ್ಛಿಕ)",
  "What is the event for? Add any details the canteen should know.": "ಕಾರ್ಯಕ್ರಮದ ಉದ್ದೇಶವೇನು? ಕ್ಯಾಂಟೀನ್ ತಿಳಿಯಬೇಕಾದ ವಿವರಗಳನ್ನು ಸೇರಿಸಿ.", "About your event (optional)": "ಕಾರ್ಯಕ್ರಮದ ಬಗ್ಗೆ (ಐಚ್ಛಿಕ)",
  "Fixed display size: 16:10 landscape · 1200 × 750 px recommended. Images are cropped to this frame.": "ನಿಗದಿತ ಪ್ರದರ್ಶನ ಗಾತ್ರ: 16:10 ಲ್ಯಾಂಡ್‌ಸ್ಕೇಪ್ · 1200 × 750 px ಶಿಫಾರಸು. ಚಿತ್ರಗಳನ್ನು ಈ ಚೌಕಟ್ಟಿಗೆ ಕತ್ತರಿಸಲಾಗುತ್ತದೆ.",
  "Event image preview frame": "ಕಾರ್ಯಕ್ರಮದ ಚಿತ್ರ ಪೂರ್ವವೀಕ್ಷಣೆ ಚೌಕಟ್ಟು", "Your event image preview · 16:10": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ಚಿತ್ರ ಪೂರ್ವವೀಕ್ಷಣೆ · 16:10",
  "3 · Create a 7-digit event access code": "3 · 7 ಅಂಕಿಯ ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶ ಕೋಡ್ ರಚಿಸಿ", "Share this code with attendees. They will use it to view the published event and request a token.": "ಈ ಕೋಡ್ ಅನ್ನು ಭಾಗವಹಿಸುವವರಿಗೆ ನೀಡಿ. ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮ ನೋಡಲು ಮತ್ತು ಟೋಕನ್ ಕೇಳಲು ಅವರು ಇದನ್ನು ಬಳಸುತ್ತಾರೆ.",
  "Choose food": "ಆಹಾರ ಆಯ್ಕೆಮಾಡಿ", "Loading your event requests…": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ…", "Your event requests will appear here": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ",
  "After you send a request, use this space to review the canteen's response, quotation and event progress.": "ವಿನಂತಿ ಕಳುಹಿಸಿದ ನಂತರ ಕ್ಯಾಂಟೀನ್‌ನ ಉತ್ತರ, ಉಲ್ಲೇಖ ಮತ್ತು ಕಾರ್ಯಕ್ರಮದ ಪ್ರಗತಿಯನ್ನು ಇಲ್ಲಿ ಪರಿಶೀಲಿಸಿ.",
  "TRACK PROGRESS": "ಪ್ರಗತಿ ಗಮನಿಸಿ", "Your event requests": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗಳು", "Each card shows the canteen's latest response, quotation, participant tokens and next steps.": "ಪ್ರತಿ ಕಾರ್ಡ್‌ನಲ್ಲಿ ಕ್ಯಾಂಟೀನ್‌ನ ಇತ್ತೀಚಿನ ಉತ್ತರ, ಉಲ್ಲೇಖ, ಭಾಗವಹಿಸುವವರ ಟೋಕನ್‌ಗಳು ಮತ್ತು ಮುಂದಿನ ಹಂತಗಳು ಕಾಣಿಸುತ್ತವೆ.",
  "Faculty food request and estimated budget": "ಅಧ್ಯಾಪಕರ ಆಹಾರ ವಿನಂತಿ ಮತ್ತು ಅಂದಾಜು ಬಜೆಟ್", "Event statistics": "ಕಾರ್ಯಕ್ರಮದ ಅಂಕಿಅಂಶಗಳು",
});

const eventDashboardTranslations: Record<Exclude<DashboardLanguage, "en">, Record<string, string>> = {
  hi: {
    "Faculty Events": "संकाय कार्यक्रम", "Manage My Events": "मेरे कार्यक्रम प्रबंधित करें", "Event management": "कार्यक्रम प्रबंधन",
    "Enter the seven-digit Event Code to view event details and generate your participation token.": "कार्यक्रम का विवरण देखने और भागीदारी टोकन बनाने के लिए सात अंकों का कोड दर्ज करें।",
    "Loading events…": "कार्यक्रम लोड हो रहे हैं…", "No published events for this canteen yet.": "इस कैंटीन के लिए अभी कोई प्रकाशित कार्यक्रम नहीं है।",
    "7-digit Event Code": "7 अंकों का कार्यक्रम कोड", "Open Event": "कार्यक्रम खोलें", "Event details": "कार्यक्रम का विवरण",
    "Event Code verified": "कार्यक्रम कोड सत्यापित", "places remaining": "स्थान शेष", "Your event tokens": "आपके कार्यक्रम टोकन",
    "Your existing token": "आपका मौजूदा टोकन", "Your event token": "आपका कार्यक्रम टोकन", "Generate Token": "टोकन बनाएँ",
    "EVENT FULL": "कार्यक्रम के सभी स्थान भर गए", "Additional tokens": "अतिरिक्त टोकन", "Request Additional Tokens": "अतिरिक्त टोकन का अनुरोध करें",
    "Request extra event entry tokens. No food selection or order is involved. ": "कार्यक्रम में प्रवेश के लिए अतिरिक्त टोकन माँगें। इसमें भोजन चुनना या ऑर्डर करना शामिल नहीं है। ",
    "Sending request…": "अनुरोध भेजा जा रहा है…", "Remove one additional token": "एक अतिरिक्त टोकन घटाएँ", "Add one additional token": "एक अतिरिक्त टोकन बढ़ाएँ",
    "Faculty Event Requests": "संकाय कार्यक्रम अनुरोध", "Review event details and instructions, confirm food and pricing, then publish after faculty approval.": "कार्यक्रम का विवरण और निर्देश देखें, भोजन व कीमत तय करें, फिर संकाय की मंज़ूरी के बाद प्रकाशित करें।",
    "Create a Faculty Event": "संकाय कार्यक्रम बनाएँ", "Follow these steps to submit your event for canteen review.": "कैंटीन की समीक्षा के लिए कार्यक्रम भेजने हेतु ये चरण पूरे करें।",
    "1 · Event information": "1 · कार्यक्रम की जानकारी", "FACULTY EVENT DETAILS": "संकाय कार्यक्रम का विवरण", "Describe the event": "कार्यक्रम का विवरण लिखें",
    "Event name": "कार्यक्रम का नाम", "Event date": "कार्यक्रम की तारीख", Venue: "स्थान", "Building, hall or location": "भवन, सभागार या स्थान",
    "2 · Expected participants": "2 · अपेक्षित प्रतिभागी", "Expected participants": "अपेक्षित प्रतिभागी", "3 · Seven-digit Event Access Code": "3 · सात अंकों का कार्यक्रम प्रवेश कोड",
    "This event will be sent privately to ": "यह कार्यक्रम निजी रूप से यहाँ भेजा जाएगा: ", ". It becomes visible to users after approval and publication.": "। मंज़ूरी और प्रकाशन के बाद यह उपयोगकर्ताओं को दिखाई देगा।",
    "4 · Food menu selection": "4 · भोजन मेनू चयन", "Food preparation request": "भोजन तैयार करने का अनुरोध", "Selected canteen:": "चुनी गई कैंटीन:", MENU: "मेनू", "Selected items": "चुनी गई चीज़ें",
    "5 · Message to Canteen (Optional)": "5 · कैंटीन के लिए संदेश (वैकल्पिक)", "Special instructions or notes for the canteen": "कैंटीन के लिए विशेष निर्देश या संदेश",
    "6. Submit Food Request": "6. भोजन अनुरोध भेजें", "Submit Food Request": "भोजन अनुरोध भेजें", "Sending…": "भेजा जा रहा है…",
    "Event Requests": "कार्यक्रम अनुरोध", "Review each canteen response, quotation, budget and publication stage.": "कैंटीन का जवाब, कोटेशन, बजट और प्रकाशन की स्थिति देखें।",
    "Canteen response:": "कैंटीन का जवाब:", "Waiting for the canteen": "कैंटीन के जवाब की प्रतीक्षा है", "Quotation:": "कोटेशन:",
    "Estimated budget": "अनुमानित बजट", "Token capacity": "टोकन क्षमता", "Publication status:": "प्रकाशन की स्थिति:", "Below · Manage Events": "नीचे · कार्यक्रम प्रबंधित करें", "Manage Events": "कार्यक्रम प्रबंधित करें",
    "Open an event to edit its details, review tokens, or monitor participants and expenditure.": "कार्यक्रम का विवरण बदलने, टोकन देखने या प्रतिभागियों और खर्च की निगरानी के लिए कार्यक्रम खोलें।",
    PENDING: "लंबित", ACCEPTED: "स्वीकृत", "QUOTATION DUE": "कोटेशन देना बाकी", "QUOTATION RECEIVED": "कोटेशन प्राप्त",
    "CHANGES REQUESTED": "बदलाव का अनुरोध", APPROVED: "मंज़ूर", "ACCEPTED & PUBLISHED": "स्वीकृत और प्रकाशित", REJECTED: "अस्वीकृत", CANCELLED: "रद्द", COMPLETED: "पूरा हुआ", CLOSED: "बंद",
    "Student additional token requests": "छात्रों के अतिरिक्त टोकन अनुरोध", "Approve and issue tokens": "मंज़ूर करके टोकन जारी करें", "Reject request": "अनुरोध अस्वीकार करें",
    "Optional note for student and faculty": "छात्र और संकाय के लिए वैकल्पिक संदेश", "Additional quantity confirmation": "अतिरिक्त मात्रा की पुष्टि",
    "Faculty requested quantities": "संकाय द्वारा माँगी गई मात्रा", "Confirm preparation capacity": "तैयारी की क्षमता की पुष्टि करें", "Additional capacity request sent.": "अतिरिक्त क्षमता का अनुरोध भेजा गया।",
    "Request additional tokens": "अतिरिक्त टोकन माँगें", "Send capacity request": "क्षमता अनुरोध भेजें", "A capacity request is already awaiting the canteen.": "क्षमता अनुरोध कैंटीन की प्रतीक्षा में है।",
    "Faculty food request": "संकाय का भोजन अनुरोध", "Canteen quotation and confirmed food": "कैंटीन का कोटेशन और तय भोजन", "Faculty instructions": "संकाय के निर्देश", "Faculty response": "संकाय का जवाब",
    "Event Code:": "कार्यक्रम कोड:", "Change event details": "कार्यक्रम का विवरण बदलें", "Close event editor": "कार्यक्रम संपादक बंद करें", "Save event details": "कार्यक्रम का विवरण सहेजें",
    "Approved capacity": "मंज़ूर क्षमता", "Tokens issued": "जारी टोकन", "Tokens remaining": "शेष टोकन", "Tokens collected": "एकत्र टोकन", "Cancelled tokens": "रद्द टोकन", "Canteen allocation": "कैंटीन आवंटन", "Final expenditure": "अंतिम खर्च",
    "Token verification and serving progress": "टोकन सत्यापन और परोसने की प्रगति", "Verify & mark served": "सत्यापित करके परोसा हुआ दर्ज करें", "Actual food quantities served": "परोसे गए भोजन की वास्तविक मात्रा", "Save served quantities": "परोसी गई मात्रा सहेजें",
    "Faculty event request": "संकाय कार्यक्रम अनुरोध", "Accept or reject this request. Accepted events stay private until you confirm quantities and pricing and publish.": "इस अनुरोध को स्वीकार या अस्वीकार करें। मात्रा और कीमत तय करके प्रकाशित करने तक स्वीकृत कार्यक्रम निजी रहेगा।",
    "Accept event request": "कार्यक्रम अनुरोध स्वीकार करें", "Prepare event quotation": "कार्यक्रम का कोटेशन तैयार करें", "Select requested dishes or alternatives, confirm quantities, and enter event prices. Faculty must approve before publishing.": "माँगे गए व्यंजन या विकल्प चुनें, मात्रा तय करें और कार्यक्रम की कीमत भरें। प्रकाशित करने से पहले संकाय की मंज़ूरी ज़रूरी है।",
    "Send quotation to Faculty": "संकाय को कोटेशन भेजें", "Canteen quotation received": "कैंटीन का कोटेशन प्राप्त हुआ", "Proposed food and prices": "प्रस्तावित भोजन और कीमतें",
    "Request changes": "बदलाव माँगें", "Approve quotation": "कोटेशन मंज़ूर करें", "Faculty approved the quotation": "संकाय ने कोटेशन मंज़ूर किया",
    "Confirm and Publish": "पुष्टि करके प्रकाशित करें", "Note for Faculty (optional)": "संकाय के लिए संदेश (वैकल्पिक)", "Note for faculty (optional)": "संकाय के लिए संदेश (वैकल्पिक)",
    "Quotation note for ": "कोटेशन पर जवाब — ", "Review note for ": "समीक्षा संदेश — ", "Canteen note:": "कैंटीन का संदेश:",
    "Items requested:": "माँगी गई चीज़ें:", "Faculty requested:": "संकाय ने माँगा:", "Alternative menu item": "मेनू का वैकल्पिक व्यंजन", "Event price (INR)": "कार्यक्रम की कीमत (₹)",
    "Estimated quotation total:": "कोटेशन का अनुमानित कुल:", "No items selected yet.": "अभी कोई चीज़ नहीं चुनी गई।", "Loading available menu items…": "उपलब्ध मेनू लोड हो रहा है…",
    "This canteen has no available menu items right now.": "इस कैंटीन में अभी मेनू की कोई चीज़ उपलब्ध नहीं है।", "Items": "चीज़ें", "total": "कुल",
    "There are not enough event places remaining for that request.": "इस अनुरोध के लिए कार्यक्रम में पर्याप्त स्थान शेष नहीं हैं।", "Could not request additional event tokens.": "अतिरिक्त कार्यक्रम टोकन का अनुरोध नहीं भेजा जा सका।",
    "You already have an additional token request waiting for the canteen.": "आपका एक अतिरिक्त टोकन अनुरोध पहले से कैंटीन की प्रतीक्षा में है।",
    "Additional token request rejected.": "अतिरिक्त टोकन अनुरोध अस्वीकार किया गया।", "There is no longer enough event capacity to approve this request.": "इस अनुरोध को मंज़ूर करने के लिए अब पर्याप्त कार्यक्रम क्षमता नहीं है।",
    "This token request was already handled or could not be updated.": "यह टोकन अनुरोध पहले ही पूरा हो चुका है या अपडेट नहीं हो सका।",
    "Event availability is temporarily unavailable. Please try again shortly.": "कार्यक्रम की उपलब्धता अभी नहीं दिख रही है। थोड़ी देर बाद फिर प्रयास करें।",
    "That Event Code is invalid or this event is not published for the canteen.": "यह कार्यक्रम कोड गलत है या कार्यक्रम इस कैंटीन के लिए प्रकाशित नहीं है।",
    "Could not load events. Reconnecting…": "कार्यक्रम लोड नहीं हुए। फिर से जोड़ रहे हैं…", "Event availability is temporarily unavailable. Refreshing automatically…": "कार्यक्रम की उपलब्धता अभी नहीं दिख रही है। अपने आप रीफ़्रेश हो रही है…",
  },
  kn: {
    "Faculty Events": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮಗಳು", "Manage My Events": "ನನ್ನ ಕಾರ್ಯಕ್ರಮಗಳನ್ನು ನಿರ್ವಹಿಸಿ", "Event management": "ಕಾರ್ಯಕ್ರಮ ನಿರ್ವಹಣೆ",
    "Enter the seven-digit Event Code to view event details and generate your participation token.": "ಕಾರ್ಯಕ್ರಮದ ವಿವರಗಳನ್ನು ನೋಡಲು ಮತ್ತು ಭಾಗವಹಿಸುವ ಟೋಕನ್ ಪಡೆಯಲು ಏಳು ಅಂಕಿಗಳ ಕೋಡ್ ನಮೂದಿಸಿ.",
    "Loading events…": "ಕಾರ್ಯಕ್ರಮಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗುತ್ತಿದೆ…", "No published events for this canteen yet.": "ಈ ಕ್ಯಾಂಟೀನ್‌ಗೆ ಇನ್ನೂ ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮಗಳಿಲ್ಲ.",
    "7-digit Event Code": "7 ಅಂಕಿಗಳ ಕಾರ್ಯಕ್ರಮ ಕೋಡ್", "Open Event": "ಕಾರ್ಯಕ್ರಮ ತೆರೆಯಿರಿ", "Event details": "ಕಾರ್ಯಕ್ರಮದ ವಿವರಗಳು",
    "Event Code verified": "ಕಾರ್ಯಕ್ರಮ ಕೋಡ್ ಪರಿಶೀಲಿಸಲಾಗಿದೆ", "places remaining": "ಸ್ಥಳಗಳು ಉಳಿದಿವೆ", "Your event tokens": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್‌ಗಳು",
    "Your existing token": "ನಿಮ್ಮ ಈಗಿನ ಟೋಕನ್", "Your event token": "ನಿಮ್ಮ ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್", "Generate Token": "ಟೋಕನ್ ರಚಿಸಿ",
    "EVENT FULL": "ಕಾರ್ಯಕ್ರಮದ ಎಲ್ಲಾ ಸ್ಥಳಗಳು ಭರ್ತಿಯಾಗಿವೆ", "Additional tokens": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್‌ಗಳು", "Request Additional Tokens": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್‌ಗಳನ್ನು ಕೇಳಿ",
    "Request extra event entry tokens. No food selection or order is involved. ": "ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶಕ್ಕೆ ಹೆಚ್ಚುವರಿ ಟೋಕನ್‌ಗಳನ್ನು ಕೇಳಿ. ಆಹಾರ ಆಯ್ಕೆ ಅಥವಾ ಆರ್ಡರ್ ಇಲ್ಲ. ",
    "Sending request…": "ವಿನಂತಿ ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…", "Remove one additional token": "ಒಂದು ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ಕಡಿಮೆ ಮಾಡಿ", "Add one additional token": "ಒಂದು ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ಸೇರಿಸಿ",
    "Faculty Event Requests": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗಳು", "Review event details and instructions, confirm food and pricing, then publish after faculty approval.": "ಕಾರ್ಯಕ್ರಮದ ವಿವರ ಮತ್ತು ಸೂಚನೆಗಳನ್ನು ಪರಿಶೀಲಿಸಿ, ಆಹಾರ ಮತ್ತು ಬೆಲೆ ದೃಢಪಡಿಸಿ, ಅಧ್ಯಾಪಕರ ಅನುಮೋದನೆಯ ನಂತರ ಪ್ರಕಟಿಸಿ.",
    "Create a Faculty Event": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮ ರಚಿಸಿ", "Follow these steps to submit your event for canteen review.": "ಕ್ಯಾಂಟೀನ್ ಪರಿಶೀಲನೆಗೆ ಕಾರ್ಯಕ್ರಮ ಕಳುಹಿಸಲು ಈ ಹಂತಗಳನ್ನು ಅನುಸರಿಸಿ.",
    "1 · Event information": "1 · ಕಾರ್ಯಕ್ರಮದ ಮಾಹಿತಿ", "FACULTY EVENT DETAILS": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮದ ವಿವರಗಳು", "Describe the event": "ಕಾರ್ಯಕ್ರಮವನ್ನು ವಿವರಿಸಿ",
    "Event name": "ಕಾರ್ಯಕ್ರಮದ ಹೆಸರು", "Event date": "ಕಾರ್ಯಕ್ರಮದ ದಿನಾಂಕ", Venue: "ಸ್ಥಳ", "Building, hall or location": "ಕಟ್ಟಡ, ಸಭಾಂಗಣ ಅಥವಾ ಸ್ಥಳ",
    "2 · Expected participants": "2 · ನಿರೀಕ್ಷಿತ ಭಾಗವಹಿಸುವವರು", "Expected participants": "ನಿರೀಕ್ಷಿತ ಭಾಗವಹಿಸುವವರು", "3 · Seven-digit Event Access Code": "3 · ಏಳು ಅಂಕಿಗಳ ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶ ಕೋಡ್",
    "This event will be sent privately to ": "ಈ ಕಾರ್ಯಕ್ರಮವನ್ನು ಖಾಸಗಿಯಾಗಿ ಇವರಿಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ: ", ". It becomes visible to users after approval and publication.": ". ಅನುಮೋದಿಸಿ ಪ್ರಕಟಿಸಿದ ನಂತರ ಬಳಕೆದಾರರಿಗೆ ಕಾಣಿಸುತ್ತದೆ.",
    "4 · Food menu selection": "4 · ಆಹಾರ ಮೆನು ಆಯ್ಕೆ", "Food preparation request": "ಆಹಾರ ತಯಾರಿಕೆಯ ವಿನಂತಿ", "Selected canteen:": "ಆಯ್ಕೆ ಮಾಡಿದ ಕ್ಯಾಂಟೀನ್:", MENU: "ಮೆನು", "Selected items": "ಆಯ್ಕೆ ಮಾಡಿದ ಪದಾರ್ಥಗಳು",
    "5 · Message to Canteen (Optional)": "5 · ಕ್ಯಾಂಟೀನ್‌ಗೆ ಸಂದೇಶ (ಐಚ್ಛಿಕ)", "Special instructions or notes for the canteen": "ಕ್ಯಾಂಟೀನ್‌ಗೆ ವಿಶೇಷ ಸೂಚನೆ ಅಥವಾ ಟಿಪ್ಪಣಿ",
    "6. Submit Food Request": "6. ಆಹಾರದ ವಿನಂತಿ ಸಲ್ಲಿಸಿ", "Submit Food Request": "ಆಹಾರದ ವಿನಂತಿ ಸಲ್ಲಿಸಿ", "Sending…": "ಕಳುಹಿಸಲಾಗುತ್ತಿದೆ…",
    "Event Requests": "ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗಳು", "Review each canteen response, quotation, budget and publication stage.": "ಕ್ಯಾಂಟೀನ್ ಉತ್ತರ, ಉಲ್ಲೇಖ, ಬಜೆಟ್ ಮತ್ತು ಪ್ರಕಟಣೆ ಹಂತವನ್ನು ಪರಿಶೀಲಿಸಿ.",
    "Canteen response:": "ಕ್ಯಾಂಟೀನ್ ಉತ್ತರ:", "Waiting for the canteen": "ಕ್ಯಾಂಟೀನ್ ಉತ್ತರಕ್ಕಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ", "Quotation:": "ಉಲ್ಲೇಖ:",
    "Estimated budget": "ಅಂದಾಜು ಬಜೆಟ್", "Token capacity": "ಟೋಕನ್ ಸಾಮರ್ಥ್ಯ", "Publication status:": "ಪ್ರಕಟಣೆ ಸ್ಥಿತಿ:", "Below · Manage Events": "ಕೆಳಗೆ · ಕಾರ್ಯಕ್ರಮ ನಿರ್ವಹಣೆ", "Manage Events": "ಕಾರ್ಯಕ್ರಮ ನಿರ್ವಹಿಸಿ",
    "Open an event to edit its details, review tokens, or monitor participants and expenditure.": "ವಿವರ ಬದಲಾಯಿಸಲು, ಟೋಕನ್ ಪರಿಶೀಲಿಸಲು ಅಥವಾ ಭಾಗವಹಿಸುವವರು ಮತ್ತು ವೆಚ್ಚ ಗಮನಿಸಲು ಕಾರ್ಯಕ್ರಮ ತೆರೆಯಿರಿ.",
    PENDING: "ಬಾಕಿ", ACCEPTED: "ಸ್ವೀಕರಿಸಲಾಗಿದೆ", "QUOTATION DUE": "ಉಲ್ಲೇಖ ಬಾಕಿ", "QUOTATION RECEIVED": "ಉಲ್ಲೇಖ ಬಂದಿದೆ",
    "CHANGES REQUESTED": "ಬದಲಾವಣೆ ಕೇಳಲಾಗಿದೆ", APPROVED: "ಅನುಮೋದಿಸಲಾಗಿದೆ", "ACCEPTED & PUBLISHED": "ಸ್ವೀಕರಿಸಿ ಪ್ರಕಟಿಸಲಾಗಿದೆ", REJECTED: "ತಿರಸ್ಕರಿಸಲಾಗಿದೆ", CANCELLED: "ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ", COMPLETED: "ಪೂರ್ಣಗೊಂಡಿದೆ", CLOSED: "ಮುಚ್ಚಲಾಗಿದೆ",
    "Student additional token requests": "ವಿದ್ಯಾರ್ಥಿಗಳ ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ವಿನಂತಿಗಳು", "Approve and issue tokens": "ಅನುಮೋದಿಸಿ ಟೋಕನ್ ನೀಡಿ", "Reject request": "ವಿನಂತಿ ತಿರಸ್ಕರಿಸಿ",
    "Optional note for student and faculty": "ವಿದ್ಯಾರ್ಥಿ ಮತ್ತು ಅಧ್ಯಾಪಕರಿಗೆ ಐಚ್ಛಿಕ ಟಿಪ್ಪಣಿ", "Additional quantity confirmation": "ಹೆಚ್ಚುವರಿ ಪ್ರಮಾಣ ದೃಢೀಕರಣ",
    "Faculty requested quantities": "ಅಧ್ಯಾಪಕರು ಕೇಳಿದ ಪ್ರಮಾಣ", "Confirm preparation capacity": "ತಯಾರಿ ಸಾಮರ್ಥ್ಯ ದೃಢೀಕರಿಸಿ", "Additional capacity request sent.": "ಹೆಚ್ಚುವರಿ ಸಾಮರ್ಥ್ಯದ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ.",
    "Request additional tokens": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ಕೇಳಿ", "Send capacity request": "ಸಾಮರ್ಥ್ಯದ ವಿನಂತಿ ಕಳುಹಿಸಿ", "A capacity request is already awaiting the canteen.": "ಸಾಮರ್ಥ್ಯದ ವಿನಂತಿ ಈಗಾಗಲೇ ಕ್ಯಾಂಟೀನ್ ಪರಿಶೀಲನೆಗೆ ಕಾಯುತ್ತಿದೆ.",
    "Faculty food request": "ಅಧ್ಯಾಪಕರ ಆಹಾರದ ವಿನಂತಿ", "Canteen quotation and confirmed food": "ಕ್ಯಾಂಟೀನ್ ಉಲ್ಲೇಖ ಮತ್ತು ದೃಢಪಡಿಸಿದ ಆಹಾರ", "Faculty instructions": "ಅಧ್ಯಾಪಕರ ಸೂಚನೆಗಳು", "Faculty response": "ಅಧ್ಯಾಪಕರ ಉತ್ತರ",
    "Event Code:": "ಕಾರ್ಯಕ್ರಮ ಕೋಡ್:", "Change event details": "ಕಾರ್ಯಕ್ರಮದ ವಿವರ ಬದಲಾಯಿಸಿ", "Close event editor": "ಕಾರ್ಯಕ್ರಮ ಸಂಪಾದಕ ಮುಚ್ಚಿ", "Save event details": "ಕಾರ್ಯಕ್ರಮದ ವಿವರ ಉಳಿಸಿ",
    "Approved capacity": "ಅನುಮೋದಿತ ಸಾಮರ್ಥ್ಯ", "Tokens issued": "ನೀಡಿದ ಟೋಕನ್‌ಗಳು", "Tokens remaining": "ಉಳಿದ ಟೋಕನ್‌ಗಳು", "Tokens collected": "ಪಡೆದ ಟೋಕನ್‌ಗಳು", "Cancelled tokens": "ರದ್ದಾದ ಟೋಕನ್‌ಗಳು", "Canteen allocation": "ಕ್ಯಾಂಟೀನ್ ಹಂಚಿಕೆ", "Final expenditure": "ಅಂತಿಮ ವೆಚ್ಚ",
    "Token verification and serving progress": "ಟೋಕನ್ ಪರಿಶೀಲನೆ ಮತ್ತು ವಿತರಣೆ ಪ್ರಗತಿ", "Verify & mark served": "ಪರಿಶೀಲಿಸಿ ವಿತರಿಸಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಿ", "Actual food quantities served": "ವಿತರಿಸಿದ ಆಹಾರದ ನಿಜವಾದ ಪ್ರಮಾಣ", "Save served quantities": "ವಿತರಿಸಿದ ಪ್ರಮಾಣ ಉಳಿಸಿ",
    "Faculty event request": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿ", "Accept or reject this request. Accepted events stay private until you confirm quantities and pricing and publish.": "ಈ ವಿನಂತಿ ಸ್ವೀಕರಿಸಿ ಅಥವಾ ತಿರಸ್ಕರಿಸಿ. ಪ್ರಮಾಣ ಮತ್ತು ಬೆಲೆ ದೃಢಪಡಿಸಿ ಪ್ರಕಟಿಸುವವರೆಗೆ ಸ್ವೀಕರಿಸಿದ ಕಾರ್ಯಕ್ರಮ ಖಾಸಗಿಯಾಗಿರುತ್ತದೆ.",
    "Accept event request": "ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿ ಸ್ವೀಕರಿಸಿ", "Prepare event quotation": "ಕಾರ್ಯಕ್ರಮದ ಉಲ್ಲೇಖ ಸಿದ್ಧಪಡಿಸಿ", "Select requested dishes or alternatives, confirm quantities, and enter event prices. Faculty must approve before publishing.": "ಕೇಳಿದ ತಿನಿಸು ಅಥವಾ ಪರ್ಯಾಯ ಆಯ್ಕೆ ಮಾಡಿ, ಪ್ರಮಾಣ ದೃಢಪಡಿಸಿ ಮತ್ತು ಕಾರ್ಯಕ್ರಮದ ಬೆಲೆ ನಮೂದಿಸಿ. ಪ್ರಕಟಿಸುವ ಮೊದಲು ಅಧ್ಯಾಪಕರ ಅನುಮೋದನೆ ಅಗತ್ಯ.",
    "Send quotation to Faculty": "ಅಧ್ಯಾಪಕರಿಗೆ ಉಲ್ಲೇಖ ಕಳುಹಿಸಿ", "Canteen quotation received": "ಕ್ಯಾಂಟೀನ್ ಉಲ್ಲೇಖ ಬಂದಿದೆ", "Proposed food and prices": "ಪ್ರಸ್ತಾಪಿತ ಆಹಾರ ಮತ್ತು ಬೆಲೆ",
    "Request changes": "ಬದಲಾವಣೆ ಕೇಳಿ", "Approve quotation": "ಉಲ್ಲೇಖ ಅನುಮೋದಿಸಿ", "Faculty approved the quotation": "ಅಧ್ಯಾಪಕರು ಉಲ್ಲೇಖ ಅನುಮೋದಿಸಿದ್ದಾರೆ",
    "Confirm and Publish": "ದೃಢಪಡಿಸಿ ಪ್ರಕಟಿಸಿ", "Note for Faculty (optional)": "ಅಧ್ಯಾಪಕರಿಗೆ ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)", "Note for faculty (optional)": "ಅಧ್ಯಾಪಕರಿಗೆ ಟಿಪ್ಪಣಿ (ಐಚ್ಛಿಕ)",
    "Canteen note:": "ಕ್ಯಾಂಟೀನ್ ಟಿಪ್ಪಣಿ:", "Alternative menu item": "ಪರ್ಯಾಯ ಮೆನು ಪದಾರ್ಥ", "Event price (INR)": "ಕಾರ್ಯಕ್ರಮದ ಬೆಲೆ (₹)",
    "Estimated quotation total:": "ಅಂದಾಜು ಉಲ್ಲೇಖದ ಮೊತ್ತ:", "No items selected yet.": "ಇನ್ನೂ ಯಾವುದೇ ಪದಾರ್ಥ ಆಯ್ಕೆ ಮಾಡಿಲ್ಲ.", "Loading available menu items…": "ಲಭ್ಯವಿರುವ ಮೆನು ಲೋಡ್ ಆಗುತ್ತಿದೆ…",
    "This canteen has no available menu items right now.": "ಈ ಕ್ಯಾಂಟೀನ್‌ನಲ್ಲಿ ಈಗ ಮೆನು ಪದಾರ್ಥಗಳು ಲಭ್ಯವಿಲ್ಲ.", "Items": "ಪದಾರ್ಥಗಳು", "total": "ಒಟ್ಟು",
    "There are not enough event places remaining for that request.": "ಆ ವಿನಂತಿಗೆ ಕಾರ್ಯಕ್ರಮದಲ್ಲಿ ಸಾಕಷ್ಟು ಸ್ಥಳಗಳು ಉಳಿದಿಲ್ಲ.", "Could not request additional event tokens.": "ಹೆಚ್ಚುವರಿ ಕಾರ್ಯಕ್ರಮ ಟೋಕನ್ ಕೇಳಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.",
    "You already have an additional token request waiting for the canteen.": "ನಿಮ್ಮ ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ವಿನಂತಿ ಈಗಾಗಲೇ ಕ್ಯಾಂಟೀನ್ ಪರಿಶೀಲನೆಗೆ ಕಾಯುತ್ತಿದೆ.",
    "Additional token request rejected.": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ವಿನಂತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.", "There is no longer enough event capacity to approve this request.": "ಈ ವಿನಂತಿ ಅನುಮೋದಿಸಲು ಈಗ ಸಾಕಷ್ಟು ಕಾರ್ಯಕ್ರಮ ಸಾಮರ್ಥ್ಯವಿಲ್ಲ.",
    "This token request was already handled or could not be updated.": "ಈ ಟೋಕನ್ ವಿನಂತಿ ಈಗಾಗಲೇ ನಿರ್ವಹಿಸಲಾಗಿದೆ ಅಥವಾ ನವೀಕರಿಸಲಾಗಲಿಲ್ಲ.",
    "Event availability is temporarily unavailable. Please try again shortly.": "ಕಾರ್ಯಕ್ರಮದ ಲಭ್ಯತೆ ಈಗ ತಾತ್ಕಾಲಿಕವಾಗಿ ತಿಳಿಯುತ್ತಿಲ್ಲ. ಸ್ವಲ್ಪ ಸಮಯದ ಬಳಿಕ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
    "That Event Code is invalid or this event is not published for the canteen.": "ಕಾರ್ಯಕ್ರಮ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ ಅಥವಾ ಈ ಕ್ಯಾಂಟೀನ್‌ಗೆ ಕಾರ್ಯಕ್ರಮ ಪ್ರಕಟಿಸಿಲ್ಲ.",
    "Could not load events. Reconnecting…": "ಕಾರ್ಯಕ್ರಮ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ…", "Event availability is temporarily unavailable. Refreshing automatically…": "ಕಾರ್ಯಕ್ರಮದ ಲಭ್ಯತೆ ತಾತ್ಕಾಲಿಕವಾಗಿ ತಿಳಿಯುತ್ತಿಲ್ಲ. ಸ್ವಯಂ ರಿಫ್ರೆಶ್ ಆಗುತ್ತಿದೆ…",
  },
};

Object.assign(eventDashboardTranslations.hi, {
  "Choose a published event and enter its access code to view details and generate a participation token.": "प्रकाशित कार्यक्रम चुनें और विवरण देखने के लिए उसका एक्सेस कोड दर्ज करें।",
  "Published Faculty Event": "प्रकाशित फैकल्टी कार्यक्रम", "Verify Event Access": "कार्यक्रम एक्सेस सत्यापित करें", "Verify Code": "कोड सत्यापित करें", "Verifying…": "सत्यापन हो रहा है…",
  "7-digit Event Access Code": "7 अंकों का इवेंट एक्सेस कोड", "Enter the event’s 7-digit Event Access Code to view its details and generate a token.": "विवरण देखने और टोकन बनाने के लिए कार्यक्रम का 7 अंकों का एक्सेस कोड दर्ज करें।",
  "Enter the complete 7-digit Event Access Code.": "पूरा 7 अंकों का इवेंट एक्सेस कोड दर्ज करें।", "Invalid Event Access Code. Check the 7-digit code and try again.": "इवेंट एक्सेस कोड गलत है। 7 अंकों का कोड जाँचकर फिर कोशिश करें।",
  "This event is no longer available. Enter the access code again.": "यह कार्यक्रम अब उपलब्ध नहीं है। एक्सेस कोड फिर दर्ज करें।",
  "Could not load published events. Reconnecting…": "प्रकाशित कार्यक्रम लोड नहीं हुए। फिर से कनेक्ट हो रहा है…",
  "Join this canteen to view its published event listings.": "प्रकाशित कार्यक्रम देखने के लिए इस कैंटीन से जुड़ें।",
  "Sign in with a Student, Faculty, or Guest account and join the event canteen.": "स्टूडेंट, फैकल्टी या गेस्ट खाते से साइन इन करें और कार्यक्रम वाली कैंटीन से जुड़ें।",
  "Could not load event access details. Please try again.": "कार्यक्रम की जानकारी लोड नहीं हुई। फिर से कोशिश करें।",
  "Could not load the event logo. Please try again.": "कार्यक्रम का लोगो लोड नहीं हुआ। फिर से कोशिश करें।",
  "Choose a published event to view details and generate your participation token.": "विवरण देखने और भागीदारी टोकन बनाने के लिए प्रकाशित कार्यक्रम चुनें।",
  "View Event": "कार्यक्रम देखें", "Published event": "प्रकाशित कार्यक्रम",
  "This event has reached its token capacity.": "इस कार्यक्रम के सभी टोकन उपलब्ध हो चुके हैं।",
  "This event is no longer available. Refresh and select it again.": "यह कार्यक्रम अब उपलब्ध नहीं है। रीफ़्रेश करके इसे फिर चुनें।",
  "Delete Event": "कार्यक्रम हटाएँ", "Delete this event? It will be removed from both dashboards and student listings. Existing tokens, orders and audit history will be preserved.": "क्या यह कार्यक्रम हटाएँ? यह दोनों डैशबोर्ड और छात्र सूची से हट जाएगा। मौजूदा टोकन, ऑर्डर और ऑडिट इतिहास सुरक्षित रहेंगे।",
  "Event deleted.": "कार्यक्रम हटा दिया गया।", "Could not delete this event. Please refresh and try again.": "कार्यक्रम नहीं हटाया जा सका। रीफ़्रेश करके फिर कोशिश करें।",
  "Could not create the event.": "कार्यक्रम नहीं बनाया जा सका।", "Could not send the capacity request.": "क्षमता अनुरोध नहीं भेजा जा सका।",
  "Additional capacity approved and activated.": "अतिरिक्त क्षमता मंज़ूर करके सक्रिय की गई।", "Capacity request rejected.": "क्षमता अनुरोध अस्वीकार किया गया।",
  "Set a valid quantity and price for every requested food item.": "हर माँगी गई चीज़ के लिए सही मात्रा और कीमत दर्ज करें।",
  "Could not update this request.": "यह अनुरोध अपडेट नहीं हो सका।", "Could not update this token request.": "यह टोकन अनुरोध अपडेट नहीं हो सका।",
  "Event accepted. Confirm quantities and prices, then publish it.": "कार्यक्रम स्वीकार किया गया। मात्रा और कीमत तय करके प्रकाशित करें।",
  "Event request rejected.": "कार्यक्रम अनुरोध अस्वीकार किया गया।", "Select at least one item and enter a valid price for each item.": "कम से कम एक चीज़ चुनें और हर चीज़ की सही कीमत दर्ज करें।",
  "Could not send this quotation.": "यह कोटेशन नहीं भेजा जा सका।", "Quotation approved. The canteen can now confirm and publish the event.": "कोटेशन मंज़ूर हुआ। अब कैंटीन कार्यक्रम की पुष्टि करके प्रकाशित कर सकती है।",
  "Change request sent to the canteen.": "बदलाव का अनुरोध कैंटीन को भेजा गया।", "Could not update the quotation.": "कोटेशन अपडेट नहीं हो सका।",
  "Event published. Students can now generate event tokens.": "कार्यक्रम प्रकाशित हुआ। अब छात्र कार्यक्रम टोकन बना सकते हैं।", "Event publication updated.": "कार्यक्रम की प्रकाशन स्थिति अपडेट हुई।",
  "Could not publish this event.": "यह कार्यक्रम प्रकाशित नहीं हो सका।", "Could not verify this token.": "इस टोकन का सत्यापन नहीं हो सका।",
  "Served food quantities saved.": "परोसे गए भोजन की मात्रा सहेजी गई।", "Could not save served quantities.": "परोसी गई मात्रा सहेजी नहीं जा सकी।",
  "Select at least one food item and set its quantity.": "कम से कम एक भोजन चुनें और उसकी मात्रा तय करें।", "Event details updated.": "कार्यक्रम का विवरण अपडेट हुआ।",
  "Could not update event details.": "कार्यक्रम का विवरण अपडेट नहीं हो सका।", "Event information could not be refreshed. Retrying automatically.": "कार्यक्रम की जानकारी रीफ़्रेश नहीं हुई। अपने आप फिर प्रयास हो रहा है।",
  "Event logo (optional)": "कार्यक्रम का लोगो (वैकल्पिक)", "JPG, PNG, WebP or AVIF · maximum 8 MB": "JPG, PNG, WebP या AVIF · अधिकतम 8 MB",
  "Event logo preview": "कार्यक्रम के लोगो का पूर्वावलोकन", "Choose a JPG, PNG, WebP, or AVIF image.": "JPG, PNG, WebP या AVIF तस्वीर चुनें।", "Event logos must be 8 MB or smaller.": "कार्यक्रम का लोगो 8 MB या उससे छोटा होना चाहिए।",
  "Could not save the faculty event logo.": "संकाय कार्यक्रम का लोगो सहेजा नहीं जा सका।", "You cannot change this event logo.": "आप इस कार्यक्रम का लोगो नहीं बदल सकते।",
  "Actual Food Quantities Served": "परोसे गए भोजन की वास्तविक मात्रा", "Originally requested:": "मूल अनुरोध की मात्रा:", "Actual served:": "वास्तव में परोसी गई मात्रा:", "Remaining:": "शेष मात्रा:", "Not specified": "निर्दिष्ट नहीं", "Last updated:": "अंतिम अपडेट:", "Not updated yet": "अभी अपडेट नहीं हुआ",
  "Could not generate the event token. Please try again.": "कार्यक्रम टोकन नहीं बन सका। फिर से प्रयास करें।", "Could not request additional tokens.": "अतिरिक्त टोकन का अनुरोध नहीं भेजा जा सका।",
  "Additional token request rejected.": "अतिरिक्त टोकन अनुरोध अस्वीकार किया गया।", "This event is not available. Check the Event Code.": "यह कार्यक्रम उपलब्ध नहीं है। कार्यक्रम कोड जाँचें।",
  "Join the participating canteen before requesting event tokens.": "कार्यक्रम टोकन माँगने से पहले संबंधित कैंटीन से जुड़ें।",
  "There are not enough event places remaining for that request.": "उस अनुरोध के लिए कार्यक्रम में पर्याप्त स्थान नहीं बचे हैं।",
  "You cannot review this event.": "आप इस कार्यक्रम की समीक्षा नहीं कर सकते।", "This event request was already handled.": "इस कार्यक्रम अनुरोध पर पहले ही कार्रवाई हो चुकी है।",
  "You cannot verify this event token.": "आप इस कार्यक्रम टोकन का सत्यापन नहीं कर सकते।", "There is no longer enough event capacity to approve this request.": "इस अनुरोध को मंज़ूर करने के लिए अब पर्याप्त कार्यक्रम क्षमता नहीं है।",
});
Object.assign(eventDashboardTranslations.kn, {
  "Choose a published event and enter its access code to view details and generate a participation token.": "ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮವನ್ನು ಆಯ್ಕೆ ಮಾಡಿ, ವಿವರಗಳನ್ನು ನೋಡಲು ಅದರ ಪ್ರವೇಶ ಕೋಡ್ ನಮೂದಿಸಿ.",
  "Published Faculty Event": "ಪ್ರಕಟಿತ ಫ್ಯಾಕಲ್ಟಿ ಕಾರ್ಯಕ್ರಮ", "Verify Event Access": "ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶ ಪರಿಶೀಲಿಸಿ", "Verify Code": "ಕೋಡ್ ಪರಿಶೀಲಿಸಿ", "Verifying…": "ಪರಿಶೀಲಿಸಲಾಗುತ್ತಿದೆ…",
  "7-digit Event Access Code": "7 ಅಂಕಿಯ ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶ ಕೋಡ್", "Enter the event’s 7-digit Event Access Code to view its details and generate a token.": "ವಿವರಗಳನ್ನು ನೋಡಲು ಮತ್ತು ಟೋಕನ್ ರಚಿಸಲು ಕಾರ್ಯಕ್ರಮದ 7 ಅಂಕಿಯ ಪ್ರವೇಶ ಕೋಡ್ ನಮೂದಿಸಿ.",
  "Enter the complete 7-digit Event Access Code.": "ಪೂರ್ಣ 7 ಅಂಕಿಯ ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶ ಕೋಡ್ ನಮೂದಿಸಿ.", "Invalid Event Access Code. Check the 7-digit code and try again.": "ಕಾರ್ಯಕ್ರಮ ಪ್ರವೇಶ ಕೋಡ್ ತಪ್ಪಾಗಿದೆ. 7 ಅಂಕಿಯ ಕೋಡ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  "This event is no longer available. Enter the access code again.": "ಈ ಕಾರ್ಯಕ್ರಮ ಈಗ ಲಭ್ಯವಿಲ್ಲ. ಪ್ರವೇಶ ಕೋಡ್ ಮತ್ತೆ ನಮೂದಿಸಿ.",
  "Could not load published events. Reconnecting…": "ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ಮರುಸಂಪರ್ಕಿಸಲಾಗುತ್ತಿದೆ…",
  "Join this canteen to view its published event listings.": "ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮಗಳನ್ನು ನೋಡಲು ಈ ಕ್ಯಾಂಟೀನ್‌ಗೆ ಸೇರಿ.",
  "Sign in with a Student, Faculty, or Guest account and join the event canteen.": "ವಿದ್ಯಾರ್ಥಿ, ಫ್ಯಾಕಲ್ಟಿ ಅಥವಾ ಅತಿಥಿ ಖಾತೆಯಿಂದ ಸೈನ್ ಇನ್ ಮಾಡಿ ಕಾರ್ಯಕ್ರಮದ ಕ್ಯಾಂಟೀನ್‌ಗೆ ಸೇರಿ.",
  "Could not load event access details. Please try again.": "ಕಾರ್ಯಕ್ರಮದ ವಿವರಗಳನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  "Could not load the event logo. Please try again.": "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  "Choose a published event to view details and generate your participation token.": "ವಿವರಗಳನ್ನು ವೀಕ್ಷಿಸಲು ಮತ್ತು ಭಾಗವಹಿಸುವ ಟೋಕನ್ ಪಡೆಯಲು ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮವನ್ನು ಆಯ್ಕೆಮಾಡಿ.",
  "View Event": "ಕಾರ್ಯಕ್ರಮ ವೀಕ್ಷಿಸಿ", "Published event": "ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮ",
  "This event has reached its token capacity.": "ಈ ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್ ಸಾಮರ್ಥ್ಯ ಪೂರ್ಣವಾಗಿದೆ.",
  "This event is no longer available. Refresh and select it again.": "ಈ ಕಾರ್ಯಕ್ರಮ ಇನ್ನು ಲಭ್ಯವಿಲ್ಲ. ರಿಫ್ರೆಶ್ ಮಾಡಿ ಮತ್ತೆ ಆಯ್ಕೆಮಾಡಿ.",
  "Delete Event": "ಕಾರ್ಯಕ್ರಮ ಅಳಿಸಿ", "Delete this event? It will be removed from both dashboards and student listings. Existing tokens, orders and audit history will be preserved.": "ಈ ಕಾರ್ಯಕ್ರಮವನ್ನು ಅಳಿಸಬೇಕೇ? ಇದು ಎರಡೂ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ಗಳು ಮತ್ತು ವಿದ್ಯಾರ್ಥಿಗಳ ಪಟ್ಟಿಯಿಂದ ತೆಗೆದುಹಾಕಲಾಗುತ್ತದೆ. ಈಗಿರುವ ಟೋಕನ್‌ಗಳು, ಆರ್ಡರ್‌ಗಳು ಮತ್ತು ಆಡಿಟ್ ಇತಿಹಾಸ ಉಳಿಯುತ್ತವೆ.",
  "Event deleted.": "ಕಾರ್ಯಕ್ರಮ ಅಳಿಸಲಾಗಿದೆ.", "Could not delete this event. Please refresh and try again.": "ಕಾರ್ಯಕ್ರಮ ಅಳಿಸಲಾಗಲಿಲ್ಲ. ರಿಫ್ರೆಶ್ ಮಾಡಿ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.",
  "Could not create the event.": "ಕಾರ್ಯಕ್ರಮ ರಚಿಸಲಾಗಲಿಲ್ಲ.", "Could not send the capacity request.": "ಸಾಮರ್ಥ್ಯದ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ.",
  "Additional capacity approved and activated.": "ಹೆಚ್ಚುವರಿ ಸಾಮರ್ಥ್ಯ ಅನುಮೋದಿಸಿ ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿದೆ.", "Capacity request rejected.": "ಸಾಮರ್ಥ್ಯದ ವಿನಂತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.",
  "Set a valid quantity and price for every requested food item.": "ಕೇಳಿದ ಪ್ರತಿಯೊಂದು ಆಹಾರ ಪದಾರ್ಥದ ಸರಿಯಾದ ಪ್ರಮಾಣ ಮತ್ತು ಬೆಲೆ ನಮೂದಿಸಿ.",
  "Could not update this request.": "ಈ ವಿನಂತಿ ನವೀಕರಿಸಲಾಗಲಿಲ್ಲ.", "Could not update this token request.": "ಈ ಟೋಕನ್ ವಿನಂತಿ ನವೀಕರಿಸಲಾಗಲಿಲ್ಲ.",
  "Event accepted. Confirm quantities and prices, then publish it.": "ಕಾರ್ಯಕ್ರಮ ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಪ್ರಮಾಣ ಮತ್ತು ಬೆಲೆ ದೃಢಪಡಿಸಿ ಪ್ರಕಟಿಸಿ.",
  "Event request rejected.": "ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.", "Select at least one item and enter a valid price for each item.": "ಕನಿಷ್ಠ ಒಂದು ಪದಾರ್ಥ ಆಯ್ಕೆ ಮಾಡಿ, ಪ್ರತಿಯೊಂದಕ್ಕೂ ಸರಿಯಾದ ಬೆಲೆ ನಮೂದಿಸಿ.",
  "Could not send this quotation.": "ಈ ಉಲ್ಲೇಖ ಕಳುಹಿಸಲಾಗಲಿಲ್ಲ.", "Quotation approved. The canteen can now confirm and publish the event.": "ಉಲ್ಲೇಖ ಅನುಮೋದಿಸಲಾಗಿದೆ. ಈಗ ಕ್ಯಾಂಟೀನ್ ಕಾರ್ಯಕ್ರಮ ದೃಢಪಡಿಸಿ ಪ್ರಕಟಿಸಬಹುದು.",
  "Change request sent to the canteen.": "ಬದಲಾವಣೆಯ ವಿನಂತಿಯನ್ನು ಕ್ಯಾಂಟೀನ್‌ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ.", "Could not update the quotation.": "ಉಲ್ಲೇಖ ನವೀಕರಿಸಲಾಗಲಿಲ್ಲ.",
  "Event published. Students can now generate event tokens.": "ಕಾರ್ಯಕ್ರಮ ಪ್ರಕಟಿಸಲಾಗಿದೆ. ಈಗ ವಿದ್ಯಾರ್ಥಿಗಳು ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್ ಪಡೆಯಬಹುದು.", "Event publication updated.": "ಕಾರ್ಯಕ್ರಮದ ಪ್ರಕಟಣೆ ಸ್ಥಿತಿ ನವೀಕರಿಸಲಾಗಿದೆ.",
  "Could not publish this event.": "ಈ ಕಾರ್ಯಕ್ರಮ ಪ್ರಕಟಿಸಲಾಗಲಿಲ್ಲ.", "Could not verify this token.": "ಈ ಟೋಕನ್ ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ.",
  "Served food quantities saved.": "ವಿತರಿಸಿದ ಆಹಾರದ ಪ್ರಮಾಣ ಉಳಿಸಲಾಗಿದೆ.", "Could not save served quantities.": "ವಿತರಿಸಿದ ಪ್ರಮಾಣ ಉಳಿಸಲಾಗಲಿಲ್ಲ.",
  "Select at least one food item and set its quantity.": "ಕನಿಷ್ಠ ಒಂದು ಆಹಾರ ಪದಾರ್ಥ ಆಯ್ಕೆ ಮಾಡಿ ಅದರ ಪ್ರಮಾಣ ನಿಗದಿಪಡಿಸಿ.", "Event details updated.": "ಕಾರ್ಯಕ್ರಮದ ವಿವರ ನವೀಕರಿಸಲಾಗಿದೆ.",
  "Could not update event details.": "ಕಾರ್ಯಕ್ರಮದ ವಿವರ ನವೀಕರಿಸಲಾಗಲಿಲ್ಲ.", "Event information could not be refreshed. Retrying automatically.": "ಕಾರ್ಯಕ್ರಮದ ಮಾಹಿತಿ ರಿಫ್ರೆಶ್ ಆಗಲಿಲ್ಲ. ಸ್ವಯಂ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲಾಗುತ್ತಿದೆ.",
  "Event logo (optional)": "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ (ಐಚ್ಛಿಕ)", "JPG, PNG, WebP or AVIF · maximum 8 MB": "JPG, PNG, WebP ಅಥವಾ AVIF · ಗರಿಷ್ಠ 8 MB",
  "Event logo preview": "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ ಮುನ್ನೋಟ", "Choose a JPG, PNG, WebP, or AVIF image.": "JPG, PNG, WebP ಅಥವಾ AVIF ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ.", "Event logos must be 8 MB or smaller.": "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ 8 MB ಅಥವಾ ಕಡಿಮೆ ಇರಬೇಕು.",
  "Could not save the faculty event logo.": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ ಉಳಿಸಲಾಗಲಿಲ್ಲ.", "You cannot change this event logo.": "ಈ ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ ಬದಲಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.",
  "Actual Food Quantities Served": "ವಿತರಿಸಿದ ಆಹಾರದ ನಿಜವಾದ ಪ್ರಮಾಣ", "Originally requested:": "ಮೂಲ ವಿನಂತಿಯ ಪ್ರಮಾಣ:", "Actual served:": "ನಿಜವಾಗಿ ವಿತರಿಸಿದ ಪ್ರಮಾಣ:", "Remaining:": "ಉಳಿದ ಪ್ರಮಾಣ:", "Not specified": "ನಮೂದಿಸಿಲ್ಲ", "Last updated:": "ಕೊನೆಯ ನವೀಕರಣ:", "Not updated yet": "ಇನ್ನೂ ನವೀಕರಿಸಿಲ್ಲ",
  "Could not generate the event token. Please try again.": "ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್ ರಚಿಸಲಾಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.", "Could not request additional tokens.": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ಕೇಳಲಾಗಲಿಲ್ಲ.",
  "Additional token request rejected.": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್ ವಿನಂತಿ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.", "This event is not available. Check the Event Code.": "ಈ ಕಾರ್ಯಕ್ರಮ ಲಭ್ಯವಿಲ್ಲ. ಕಾರ್ಯಕ್ರಮ ಕೋಡ್ ಪರಿಶೀಲಿಸಿ.",
  "Join the participating canteen before requesting event tokens.": "ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್ ಕೇಳುವ ಮೊದಲು ಸಂಬಂಧಿತ ಕ್ಯಾಂಟೀನ್‌ಗೆ ಸೇರಿ.",
  "There are not enough event places remaining for that request.": "ಆ ವಿನಂತಿಗೆ ಕಾರ್ಯಕ್ರಮದಲ್ಲಿ ಸಾಕಷ್ಟು ಸ್ಥಳಗಳು ಉಳಿದಿಲ್ಲ.",
  "You cannot review this event.": "ಈ ಕಾರ್ಯಕ್ರಮ ಪರಿಶೀಲಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.", "This event request was already handled.": "ಈ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗೆ ಈಗಾಗಲೇ ಕ್ರಮ ಕೈಗೊಳ್ಳಲಾಗಿದೆ.",
  "You cannot verify this event token.": "ಈ ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್ ಪರಿಶೀಲಿಸಲು ನಿಮಗೆ ಅನುಮತಿ ಇಲ್ಲ.", "There is no longer enough event capacity to approve this request.": "ಈ ವಿನಂತಿ ಅನುಮೋದಿಸಲು ಸಾಕಷ್ಟು ಕಾರ್ಯಕ್ರಮ ಸಾಮರ್ಥ್ಯ ಉಳಿದಿಲ್ಲ.",
});

Object.assign(eventDashboardTranslations.hi, {
  "EVENT LOGO (OPTIONAL)": "कार्यक्रम का लोगो (वैकल्पिक)",
  "PNG, JPG or JPEG · maximum 8 MB": "PNG, JPG या JPEG · अधिकतम 8 MB",
  "Selected file:": "चुनी गई फ़ाइल:",
  "Replace image": "तस्वीर बदलें",
  "Remove image": "तस्वीर हटाएँ",
  "Choose a JPG or PNG image.": "JPG या PNG तस्वीर चुनें।",
  "Crop / Adjust Image (optional)": "तस्वीर क्रॉप / समायोजित करें (वैकल्पिक)",
  "Drag the image to reposition it. The original upload is kept unchanged.": "तस्वीर की जगह बदलने के लिए उसे खींचें। मूल अपलोड अपरिवर्तित रहेगा।",
  "Crop shape": "क्रॉप का आकार",
  "Original proportions": "मूल अनुपात",
  "Wide (16:9)": "चौड़ा (16:9)",
  "Square (1:1)": "वर्गाकार (1:1)",
  "Zoom:": "ज़ूम:",
});

Object.assign(eventDashboardTranslations.kn, {
  "EVENT LOGO (OPTIONAL)": "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ (ಐಚ್ಛಿಕ)",
  "PNG, JPG or JPEG · maximum 8 MB": "PNG, JPG ಅಥವಾ JPEG · ಗರಿಷ್ಠ 8 MB",
  "Selected file:": "ಆಯ್ಕೆ ಮಾಡಿದ ಫೈಲ್:",
  "Replace image": "ಚಿತ್ರ ಬದಲಾಯಿಸಿ",
  "Remove image": "ಚಿತ್ರ ತೆಗೆದುಹಾಕಿ",
  "Choose a JPG or PNG image.": "JPG ಅಥವಾ PNG ಚಿತ್ರ ಆಯ್ಕೆಮಾಡಿ.",
  "Crop / Adjust Image (optional)": "ಚಿತ್ರ ಕ್ರಾಪ್ / ಹೊಂದಿಸಿ (ಐಚ್ಛಿಕ)",
  "Drag the image to reposition it. The original upload is kept unchanged.": "ಸ್ಥಾನ ಬದಲಿಸಲು ಚಿತ್ರವನ್ನು ಎಳೆಯಿರಿ. ಮೂಲ ಅಪ್‌ಲೋಡ್ ಹಾಗೆಯೇ ಉಳಿಯುತ್ತದೆ.",
  "Crop shape": "ಕ್ರಾಪ್ ಆಕಾರ",
  "Original proportions": "ಮೂಲ ಅನುಪಾತ",
  "Wide (16:9)": "ಅಗಲ (16:9)",
  "Square (1:1)": "ಚೌಕ (1:1)",
  "Zoom:": "ಝೂಮ್:",
});

Object.assign(eventDashboardTranslations.hi, {
  "Choose dishes and set the requested quantity.": "व्यंजन चुनें और अनुरोधित मात्रा तय करें।",
  "Requested quantity": "अनुरोधित मात्रा",
  "Add quantity": "मात्रा जोड़ें",
  Food: "भोजन",
  "Menu item": "मेनू आइटम",
});
Object.assign(eventDashboardTranslations.kn, {
  "Choose dishes and set the requested quantity.": "ತಿನಿಸುಗಳನ್ನು ಆಯ್ಕೆ ಮಾಡಿ ಮತ್ತು ಬೇಕಾದ ಪ್ರಮಾಣ ನಿಗದಿಪಡಿಸಿ.",
  "Requested quantity": "ಕೇಳಿದ ಪ್ರಮಾಣ",
  "Add quantity": "ಪ್ರಮಾಣ ಸೇರಿಸಿ",
  Food: "ಆಹಾರ",
  "Menu item": "ಮೆನು ಪದಾರ್ಥ",
});
Object.assign(eventDashboardTranslations.hi, {
  "Event token management": "कार्यक्रम टोकन प्रबंधन", "Create event requests, review canteen quotations and follow token capacity and serving progress.": "कार्यक्रम अनुरोध बनाएँ, कैंटीन के कोटेशन देखें और टोकन क्षमता व परोसने की प्रगति देखें।", pending: "लंबित", "quotations due": "कोटेशन बाकी", "approved to publish": "प्रकाशन के लिए स्वीकृत", "Faculty event details": "संकाय कार्यक्रम विवरण", "Event logo upload": "कार्यक्रम लोगो अपलोड", "Event venue": "कार्यक्रम स्थल", "This event will be sent privately to": "यह कार्यक्रम निजी रूप से भेजा जाएगा:", "Message to Canteen (Optional)": "कैंटीन के लिए संदेश (वैकल्पिक)", "No events for": "के लिए कोई कार्यक्रम नहीं", "yet.": "अभी तक।", "Faculty event requests": "संकाय कार्यक्रम अनुरोध", "tokens issued": "टोकन जारी", "Venue:": "स्थान:", "Expected participants:": "अपेक्षित प्रतिभागी:", "Your note to canteen:": "कैंटीन के लिए आपका नोट:", "Edit event name": "कार्यक्रम का नाम बदलें", "Edit event details": "कार्यक्रम विवरण बदलें", "Edit event date": "कार्यक्रम की तारीख बदलें", "Edit event venue": "कार्यक्रम स्थल बदलें", "Edit message to canteen": "कैंटीन का संदेश बदलें", "additional token": "अतिरिक्त टोकन", Requested: "अनुरोधित", "· account …": "· खाता …", of: "में से", "issued tokens served ·": "जारी टोकन परोसे ·", "tokens remain available.": "टोकन उपलब्ध हैं।", "Verify &amp; mark served": "सत्यापित करें और परोसा हुआ चिह्नित करें", "Faculty did not select menu items. Prepare the quotation from the faculty instructions above.": "संकाय ने मेन्यू आइटम नहीं चुने। ऊपर दिए निर्देशों के आधार पर कोटेशन तैयार करें।", "Estimated budget: ₹": "अनुमानित बजट: ₹", "Request a change (optional note)": "बदलाव का अनुरोध (वैकल्पिक नोट)", "Confirm preparation and publish when the event is ready for participants.": "तैयारी की पुष्टि करें और प्रतिभागियों के लिए तैयार होने पर कार्यक्रम प्रकाशित करें।", "A request is waiting for the canteen to confirm food quantities.": "कैंटीन द्वारा भोजन की मात्रा की पुष्टि का अनुरोध लंबित है।", "This asks the canteen to expand the overall event capacity. No new food items are selected here.": "यह कैंटीन से कार्यक्रम की कुल क्षमता बढ़ाने का अनुरोध है। यहाँ नए खाद्य आइटम नहीं चुने जाते।", "requested · proposed": "अनुरोधित · प्रस्तावित", "Faculty requested +": "संकाय ने अतिरिक्त अनुरोध किया:", "tokens. Proposed capacity:": "टोकन। प्रस्तावित क्षमता:", ". Currently approved:": "। अभी स्वीकृत:", ". Tokens issued:": "। जारी टोकन:", ". Remaining:": "। शेष:", "Close canteen menu": "कैंटीन मेन्यू बंद करें", Done: "हो गया", Loading: "लोड हो रहा है", "Confirm food quantities and prices": "भोजन की मात्रा और कीमत की पुष्टि करें", "is unavailable. Remove it from the quotation.": "उपलब्ध नहीं है। इसे कोटेशन से हटाएँ।", "Manual quotation items": "मैन्युअल कोटेशन आइटम", "MANUALLY ADD FOOD ITEMS": "खाद्य आइटम मैन्युअल रूप से जोड़ें", "+ ADD FOOD ITEM": "+ खाद्य आइटम जोड़ें", "Food item name": "खाद्य आइटम का नाम", "e.g. Chicken Biryani": "जैसे चिकन बिरयानी", Quantity: "मात्रा", "Price per item (₹)": "प्रति आइटम कीमत (₹)", "Subtotal: ₹": "उप-योग: ₹", "Remove Item": "आइटम हटाएँ", "Estimated quotation total: ₹": "अनुमानित कोटेशन कुल: ₹", "· planned": "· नियोजित", "Estimated quotation total: ?": "अनुमानित कोटेशन कुल: ?",
});
Object.assign(eventDashboardTranslations.kn, {
  "Event token management": "ಕಾರ್ಯಕ್ರಮ ಟೋಕನ್ ನಿರ್ವಹಣೆ", "Create event requests, review canteen quotations and follow token capacity and serving progress.": "ಕಾರ್ಯಕ್ರಮ ವಿನಂತಿಗಳನ್ನು ರಚಿಸಿ, ಕ್ಯಾಂಟೀನ್ ಉಲ್ಲೇಖಗಳನ್ನು ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಟೋಕನ್ ಸಾಮರ್ಥ್ಯ ಹಾಗೂ ವಿತರಣೆಯ ಪ್ರಗತಿಯನ್ನು ನೋಡಿ.", pending: "ಬಾಕಿ", "quotations due": "ಉಲ್ಲೇಖಗಳು ಬಾಕಿ", "approved to publish": "ಪ್ರಕಟಿಸಲು ಅನುಮೋದಿಸಲಾಗಿದೆ", "Faculty event details": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮದ ವಿವರಗಳು", "Event logo upload": "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ ಅಪ್‌ಲೋಡ್", "Event venue": "ಕಾರ್ಯಕ್ರಮದ ಸ್ಥಳ", "This event will be sent privately to": "ಈ ಕಾರ್ಯಕ್ರಮವನ್ನು ಖಾಸಗಿಯಾಗಿ ಕಳುಹಿಸಲಾಗುತ್ತದೆ:", "Message to Canteen (Optional)": "ಕ್ಯಾಂಟೀನ್‌ಗೆ ಸಂದೇಶ (ಐಚ್ಛಿಕ)", "No events for": "ಇವರಿಗೆ ಇನ್ನೂ ಕಾರ್ಯಕ್ರಮಗಳಿಲ್ಲ:", "yet.": "", "Faculty event requests": "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿಗಳು", "tokens issued": "ಟೋಕನ್‌ಗಳನ್ನು ನೀಡಲಾಗಿದೆ", "Venue:": "ಸ್ಥಳ:", "Expected participants:": "ನಿರೀಕ್ಷಿತ ಭಾಗವಹಿಸುವವರು:", "Your note to canteen:": "ಕ್ಯಾಂಟೀನ್‌ಗೆ ನಿಮ್ಮ ಟಿಪ್ಪಣಿ:", "Edit event name": "ಕಾರ್ಯಕ್ರಮದ ಹೆಸರನ್ನು ತಿದ್ದುಪಡಿ ಮಾಡಿ", "Edit event details": "ಕಾರ್ಯಕ್ರಮದ ವಿವರಗಳನ್ನು ತಿದ್ದುಪಡಿ ಮಾಡಿ", "Edit event date": "ಕಾರ್ಯಕ್ರಮದ ದಿನಾಂಕ ತಿದ್ದುಪಡಿ ಮಾಡಿ", "Edit event venue": "ಕಾರ್ಯಕ್ರಮದ ಸ್ಥಳ ತಿದ್ದುಪಡಿ ಮಾಡಿ", "Edit message to canteen": "ಕ್ಯಾಂಟೀನ್ ಸಂದೇಶ ತಿದ್ದುಪಡಿ ಮಾಡಿ", "additional token": "ಹೆಚ್ಚುವರಿ ಟೋಕನ್", Requested: "ವಿನಂತಿಸಲಾಗಿದೆ", "· account …": "· ಖಾತೆ …", of: "ರಲ್ಲಿ", "issued tokens served ·": "ನೀಡಿದ ಟೋಕನ್‌ಗಳಲ್ಲಿ ವಿತರಿಸಲಾಗಿದೆ ·", "tokens remain available.": "ಟೋಕನ್‌ಗಳು ಲಭ್ಯವಿವೆ.", "Verify &amp; mark served": "ಪರಿಶೀಲಿಸಿ ಮತ್ತು ವಿತರಿಸಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಿ", "Faculty did not select menu items. Prepare the quotation from the faculty instructions above.": "ಅಧ್ಯಾಪಕರು ಮೆನು ಪದಾರ್ಥಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿಲ್ಲ. ಮೇಲಿನ ಸೂಚನೆಗಳ ಆಧಾರದ ಮೇಲೆ ಉಲ್ಲೇಖ ಸಿದ್ಧಪಡಿಸಿ.", "Estimated budget: ₹": "ಅಂದಾಜು ಬಜೆಟ್: ₹", "Request a change (optional note)": "ಬದಲಾವಣೆ ಕೇಳಿ (ಐಚ್ಛಿಕ ಟಿಪ್ಪಣಿ)", "Confirm preparation and publish when the event is ready for participants.": "ತಯಾರಿಯನ್ನು ದೃಢೀಕರಿಸಿ; ಭಾಗವಹಿಸುವವರಿಗೆ ಕಾರ್ಯಕ್ರಮ ಸಿದ್ಧವಾದಾಗ ಪ್ರಕಟಿಸಿ.", "A request is waiting for the canteen to confirm food quantities.": "ಆಹಾರದ ಪ್ರಮಾಣವನ್ನು ಕ್ಯಾಂಟೀನ್ ದೃಢೀಕರಿಸುವ ವಿನಂತಿ ಬಾಕಿಯಿದೆ.", "This asks the canteen to expand the overall event capacity. No new food items are selected here.": "ಇದು ಕಾರ್ಯಕ್ರಮದ ಒಟ್ಟು ಸಾಮರ್ಥ್ಯ ಹೆಚ್ಚಿಸಲು ಕ್ಯಾಂಟೀನ್‌ಗೆ ಮಾಡುವ ವಿನಂತಿ. ಇಲ್ಲಿ ಹೊಸ ಆಹಾರ ಪದಾರ್ಥಗಳನ್ನು ಆಯ್ಕೆಮಾಡುವುದಿಲ್ಲ.", "requested · proposed": "ಕೋರಿಕೆ · ಪ್ರಸ್ತಾವಿತ", "Faculty requested +": "ಅಧ್ಯಾಪಕರು ಹೆಚ್ಚುವರಿ ಕೇಳಿದ್ದಾರೆ:", "tokens. Proposed capacity:": "ಟೋಕನ್‌ಗಳು. ಪ್ರಸ್ತಾವಿತ ಸಾಮರ್ಥ್ಯ:", ". Currently approved:": "। ಪ್ರಸ್ತುತ ಅನುಮೋದಿತ:", ". Tokens issued:": "। ನೀಡಿದ ಟೋಕನ್‌ಗಳು:", ". Remaining:": "। ಉಳಿದಿವೆ:", "Close canteen menu": "ಕ್ಯಾಂಟೀನ್ ಮೆನು ಮುಚ್ಚಿ", Done: "ಮುಗಿದಿದೆ", Loading: "ಲೋಡ್ ಆಗುತ್ತಿದೆ", "Confirm food quantities and prices": "ಆಹಾರದ ಪ್ರಮಾಣ ಮತ್ತು ಬೆಲೆಯನ್ನು ದೃಢೀಕರಿಸಿ", "is unavailable. Remove it from the quotation.": "ಲಭ್ಯವಿಲ್ಲ. ಅದನ್ನು ಉಲ್ಲೇಖದಿಂದ ತೆಗೆದುಹಾಕಿ.", "Manual quotation items": "ಹಸ್ತಚಾಲಿತ ಉಲ್ಲೇಖದ ಪದಾರ್ಥಗಳು", "MANUALLY ADD FOOD ITEMS": "ಆಹಾರ ಪದಾರ್ಥಗಳನ್ನು ಕೈಯಾರೆ ಸೇರಿಸಿ", "+ ADD FOOD ITEM": "+ ಆಹಾರ ಪದಾರ್ಥ ಸೇರಿಸಿ", "Food item name": "ಆಹಾರ ಪದಾರ್ಥದ ಹೆಸರು", "e.g. Chicken Biryani": "ಉದಾ. ಚಿಕನ್ ಬಿರಿಯಾನಿ", Quantity: "ಪ್ರಮಾಣ", "Price per item (₹)": "ಪ್ರತಿ ಪದಾರ್ಥದ ಬೆಲೆ (₹)", "Subtotal: ₹": "ಉಪಮೊತ್ತ: ₹", "Remove Item": "ಪದಾರ್ಥ ತೆಗೆದುಹಾಕಿ", "Estimated quotation total: ₹": "ಅಂದಾಜು ಉಲ್ಲೇಖದ ಒಟ್ಟು: ₹", "· planned": "· ಯೋಜಿತ", "Estimated quotation total: ?": "ಅಂದಾಜು ಉಲ್ಲೇಖದ ಒಟ್ಟು: ?",
});
Object.assign(eventDashboardTranslations.hi, {
  "Choose available items and adjust each requested quantity.": "उपलब्ध आइटम चुनें और अनुरोधित मात्रा समायोजित करें।", "items ·": "आइटम ·",
});
Object.assign(eventDashboardTranslations.kn, {
  "Choose available items and adjust each requested quantity.": "ಲಭ್ಯವಿರುವ ಪದಾರ್ಥಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ ಮತ್ತು ಬೇಕಾದ ಪ್ರಮಾಣ ಹೊಂದಿಸಿ.", "items ·": "ಪದಾರ್ಥಗಳು ·", "yet.": "ಇನ್ನೂ ಇಲ್ಲ.",
});

Object.assign(eventDashboardTranslations.hi, {
  "Event Statistics": "\u0907\u0935\u0947\u0902\u091f \u0906\u0901\u0915\u0921\u093c\u0947",
  "Expected Participants": "\u0905\u092a\u0947\u0915\u094d\u0937\u093f\u0924 \u092a\u094d\u0930\u0924\u093f\u092d\u093e\u0917\u0940",
  "Approved Capacity": "\u0938\u094d\u0935\u0940\u0915\u0943\u0924 \u0915\u094d\u0937\u092e\u0924\u093e",
  "Tokens Issued": "\u091c\u093e\u0930\u0940 \u091f\u094b\u0915\u0928",
  "Tokens Remaining": "\u0936\u0947\u0937 \u091f\u094b\u0915\u0928",
  "Tokens Collected": "\u090f\u0915\u0924\u094d\u0930 \u091f\u094b\u0915\u0928",
  "Cancelled Tokens": "\u0930\u0926\u094d\u0926 \u091f\u094b\u0915\u0928",
  "Canteen Allocation": "\u0915\u0948\u0902\u091f\u0940\u0928 \u0906\u0935\u0902\u091f\u0928",
  "Final Expenditure": "\u0905\u0902\u0924\u093f\u092e \u0935\u094d\u092f\u092f",
  "Faculty Food Request": "\u0938\u0902\u0915\u093e\u092f \u092d\u094b\u091c\u0928 \u0905\u0928\u0941\u0930\u094b\u0927",
  "Estimated Budget": "\u0905\u0928\u0941\u092e\u093e\u0928\u093f\u0924 \u092c\u091c\u091f",
  Participants: "\u092a\u094d\u0930\u0924\u093f\u092d\u093e\u0917\u0940",
});
Object.assign(eventDashboardTranslations.kn, {
  "Event Statistics": "\u0c95\u0cbe\u0cb0\u0ccd\u0caf\u0c95\u0ccd\u0cb0\u0cae\u0ca6 \u0c85\u0c82\u0c95\u0cbf\u0c85\u0c82\u0cb6\u0c97\u0cb3\u0cc1",
  "Expected Participants": "\u0ca8\u0cbf\u0cb0\u0cc0\u0c95\u0ccd\u0cb7\u0cbf\u0ca4 \u0cad\u0cbe\u0c97\u0cbf\u0c97\u0cb3\u0cc1",
  "Approved Capacity": "\u0c85\u0ca8\u0cc1\u0cae\u0ccb\u0ca6\u0cbf\u0ca4 \u0cb8\u0cbe\u0cae\u0cb0\u0ccd\u0ca5\u0ccd\u0caf",
  "Tokens Issued": "\u0ca8\u0cc0\u0ca1\u0cbf\u0ca6 \u0c9f\u0ccb\u0c95\u0ca8\u0ccd\u200c\u0c97\u0cb3\u0cc1",
  "Tokens Remaining": "\u0c89\u0cb3\u0cbf\u0ca6 \u0c9f\u0ccb\u0c95\u0ca8\u0ccd\u200c\u0c97\u0cb3\u0cc1",
  "Tokens Collected": "\u0cb8\u0c82\u0c97\u0ccd\u0cb0\u0cb9\u0cbf\u0cb8\u0cbf\u0ca6 \u0c9f\u0ccb\u0c95\u0ca8\u0ccd\u200c\u0c97\u0cb3\u0cc1",
  "Cancelled Tokens": "\u0cb0\u0ca6\u0ccd\u0ca6\u0cbe\u0ca6 \u0c9f\u0ccb\u0c95\u0ca8\u0ccd\u200c\u0c97\u0cb3\u0cc1",
  "Canteen Allocation": "\u0c95\u0ccd\u0caf\u0cbe\u0c82\u0c9f\u0cc0\u0ca8\u0ccd \u0cb9\u0c82\u0c9a\u0cbf\u0c95\u0cc6",
  "Final Expenditure": "\u0c85\u0c82\u0ca4\u0cbf\u0cae \u0cb5\u0cc6\u0c9a\u0ccd\u0c9a",
  "Faculty Food Request": "\u0c85\u0ca7\u0ccd\u0caf\u0cbe\u0caa\u0c95\u0cb0 \u0c86\u0cb9\u0cbe\u0cb0 \u0cb5\u0cbf\u0ca8\u0c82\u0ca4\u0cbf",
  "Estimated Budget": "\u0c85\u0c82\u0ca6\u0cbe\u0c9c\u0cc1 \u0cac\u0c9c\u0cc6\u0c9f\u0ccd",
  Participants: "\u0cad\u0cbe\u0c97\u0cbf\u0c97\u0cb3\u0cc1",
});
Object.assign(eventDashboardTranslations.hi, {
  "Optional: add custom food items to this quotation.": "\u0935\u0948\u0915\u0932\u094d\u092a\u093f\u0915: \u0907\u0938 \u0915\u094b\u091f\u0947\u0936\u0928 \u092e\u0947\u0902 \u0915\u0938\u094d\u091f\u092e \u0916\u093e\u0926\u094d\u092f \u0906\u0907\u091f\u092e \u091c\u094b\u0921\u093c\u0947\u0902",
  "Manual items subtotal:": "\u092e\u0948\u0928\u094d\u092f\u0941\u0905\u0932 \u0906\u0907\u091f\u092e \u0909\u092a-\u092f\u094b\u0917",
});
Object.assign(eventDashboardTranslations.kn, {
  "Optional: add custom food items to this quotation.": "\u0cb5\u0cc8\u0c95\u0cb2\u0ccd\u0caa\u0cbf\u0c95: \u0c88 \u0c89\u0cb2\u0ccd\u0cb2\u0cc7\u0c96\u0ca6\u0cb2\u0ccd\u0cb2\u0cbf \u0ca8\u0cbf\u0cb0\u0ccd\u0cae\u0cbf\u0ca4 \u0c86\u0cb9\u0cbe\u0cb0 \u0caa\u0ca6\u0cbe\u0cb0\u0ccd\u0ca5\u0c97\u0cb3\u0ca8\u0ccd\u0ca8\u0cc1 \u0cb8\u0cc7\u0cb0\u0cbf\u0cb8\u0cbf",
  "Manual items subtotal:": "\u0c95\u0cc8\u0caf\u0cbe\u0cb0\u0cc6 \u0cb8\u0cc7\u0cb0\u0cbf\u0cb8\u0cbf\u0ca6 \u0caa\u0ca6\u0cbe\u0cb0\u0ccd\u0ca5\u0c97\u0cb3 \u0c89\u0caa\u0cae\u0cca\u0ca4\u0ccd\u0ca4",
  Planned: "\u0caf\u0ccb\u0c9c\u0cbf\u0ca4",
  Served: "\u0cb5\u0cbf\u0ca4\u0cb0\u0cbf\u0cb8\u0cbf\u0ca6",
});
Object.assign(eventDashboardTranslations.hi, {
  Planned: "\u0928\u093f\u092f\u094b\u091c\u093f\u0924",
  Served: "\u092a\u0930\u094b\u0938\u0940 \u0917\u0908",
  "AWAITING FACULTY APPROVAL": "\u0938\u0902\u0915\u093e\u092f \u0915\u0940 \u092e\u0902\u091c\u093c\u0942\u0930\u0940 \u0915\u0940 \u092a\u094d\u0930\u0924\u0940\u0915\u094d\u0937\u093e",
  "The canteen's quotation is ready for your review and approval.": "\u0915\u0948\u0902\u091f\u0940\u0928 \u0915\u093e \u0915\u094b\u091f\u0947\u0936\u0928 \u0906\u092a\u0915\u0940 \u0938\u092e\u0940\u0915\u094d\u0937\u093e \u0914\u0930 \u092e\u0902\u091c\u093c\u0942\u0930\u0940 \u0915\u0947 \u0932\u093f\u090f \u0924\u0948\u092f\u093e\u0930 \u0939\u0948\u0964",
  "The quotation has been sent to the faculty and is awaiting their approval.": "\u0915\u094b\u091f\u0947\u0936\u0928 \u0938\u0902\u0915\u093e\u092f \u0915\u094b \u092d\u0947\u091c \u0926\u093f\u092f\u093e \u0917\u092f\u093e \u0939\u0948 \u0914\u0930 \u0909\u0928\u0915\u0940 \u092e\u0902\u091c\u093c\u0942\u0930\u0940 \u0915\u0940 \u092a\u094d\u0930\u0924\u0940\u0915\u094d\u0937\u093e \u0939\u0948\u0964",
});
Object.assign(eventDashboardTranslations.kn, {
  "AWAITING FACULTY APPROVAL": "\u0c85\u0ca7\u0ccd\u0caf\u0cbe\u0caa\u0c95\u0cb0 \u0c85\u0ca8\u0cc1\u0cae\u0ccb\u0ca6\u0ca8\u0cc6\u0c97\u0cbe\u0c97\u0cbf \u0c95\u0cbe\u0caf\u0cc1\u0ca4\u0ccd\u0ca4\u0cbf\u0ca6\u0cc6",
  "The canteen's quotation is ready for your review and approval.": "\u0c95\u0ccd\u0caf\u0cbe\u0c82\u0c9f\u0cc0\u0ca8\u0ccd \u0c89\u0cb2\u0ccd\u0cb2\u0cc7\u0c96\u0cb5\u0cc1 \u0ca8\u0cbf\u0cae\u0ccd\u0cae \u0caa\u0cb0\u0cbf\u0cb6\u0cc0\u0cb2\u0ca8\u0cc6 \u0cae\u0ca4\u0ccd\u0ca4\u0cc1 \u0c85\u0ca8\u0cc1\u0cae\u0ccb\u0ca6\u0ca8\u0cc6\u0c97\u0cbe\u0c97\u0cbf \u0cb8\u0cbf\u0ca6\u0ccd\u0ca7\u0cb5\u0cbf\u0ca6\u0cc6.",
  "The quotation has been sent to the faculty and is awaiting their approval.": "\u0c89\u0cb2\u0ccd\u0cb2\u0cc7\u0c96\u0cb5\u0ca8\u0ccd\u0ca8\u0cc1 \u0c85\u0ca7\u0ccd\u0caf\u0cbe\u0caa\u0c95\u0cb0\u0cbf\u0c97\u0cc6 \u0c95\u0cb3\u0cc1\u0cb9\u0cbf\u0cb8\u0cb2\u0cbe\u0c97\u0cbf\u0ca6\u0cc6 \u0cae\u0ca4\u0ccd\u0ca4\u0cc1 \u0c85\u0cb5\u0cb0 \u0c85\u0ca8\u0cc1\u0cae\u0ccb\u0ca6\u0ca8\u0cc6\u0c97\u0cbe\u0c97\u0cbf \u0c95\u0cbe\u0caf\u0cb2\u0cbe\u0c97\u0cbf\u0ca6\u0cc6.",
});

export function translateDashboardText(input: string, language: DashboardLanguage): string {
  if (language === "en") return input;
  if (input === "Space") return language === "hi" ? "\u0938\u094d\u092a\u0947\u0938" : "\u0938\u094d\u092a\u0947\u0938\u094d";
  if (input === "Shift case") return language === "hi" ? "\u0915\u0947\u0938 \u092c\u0926\u0932\u0947\u0902" : "\u0915\u0947\u0938 \u092c\u0926\u0932\u093f";
  const matchWhitespace = input.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
  const [, leading, core, trailing] = matchWhitespace;
  if (leading || trailing) return `${leading}${translateDashboardText(core!, language)}${trailing}`;
  if (eventDashboardTranslations[language][input]) return eventDashboardTranslations[language][input]!;
  const dict = dictionaries[language];
  if (dict[input]) return dict[input]!;
  const menuCount = input.match(/^MENU \((\d+)\)$/);
  if (menuCount) return `${language === "hi" ? "मेन्यू" : "ಮೆನು"} (${menuCount[1]})`;
  const facultyCount = input.match(/^(• )?FACULTY EVENTS \((\d+) REQUESTS\)$/);
  if (facultyCount) return `${facultyCount[1] ?? ""}${language === "hi" ? "संकाय कार्यक्रम" : "ಅಧ್ಯಾಪಕರ ಕಾರ್ಯಕ್ರಮಗಳು"} (${facultyCount[2]} ${language === "hi" ? "अनुरोध" : "ವಿನಂತಿಗಳು"})`;
  const analyticsMode = input.match(/^(ONLINE|OFFLINE) ANALYTICS$/);
  if (analyticsMode) return `${language === "hi" ? analyticsMode[1] === "ONLINE" ? "ऑनलाइन" : "ऑफ़लाइन" : analyticsMode[1] === "ONLINE" ? "ಆನ್‌ಲೈನ್" : "ಆಫ್‌ಲೈನ್"} ${language === "hi" ? "विश्लेषण" : "ವಿಶ್ಲೇಷಣೆ"}`;
  const offlinePaymentLabel = input.match(/^OFFLINE (cash|upi|card) · paid$/i);
  if (offlinePaymentLabel) {
    const method = offlinePaymentLabel[1]!.toLowerCase();
    const translatedMethod = method === "cash" ? dict.Cash : method === "upi" ? "UPI" : dict.Card;
    return `${dict.OFFLINE} ${translatedMethod} · ${dict.Paid}`;
  }
  const billAmount = input.match(/^(\d+) bills · (.+)$/);
  if (billAmount) return `${billAmount[1]} ${language === "hi" ? "बिल" : "ಬಿಲ್‌ಗಳು"} · ${billAmount[2]}`;
  const weekdayAttribute = input.match(/^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)(\s+.+)$/i);
  if (weekdayAttribute) {
    const day = weekdayAttribute[1]!;
    const suffix = weekdayAttribute[2]!;
    const localizedDay = dict[day] ?? day;
    const localizedSuffix = suffix.replace(/open|all day|from|to|AM\/PM|time|hour|minute/gi, token => dict[token] ?? token);
    return `${localizedDay}${localizedSuffix}`;
  }
  const patterns: [RegExp, (m: RegExpMatchArray) => string][] = [
    [/^(\d+) OFFLINE POS transaction(s?) waiting to sync to Supabase\.$/, m => language === "hi" ? `${m[1]} ऑफ़लाइन POS लेनदेन Supabase में सिंक होने की प्रतीक्षा में हैं।` : `${m[1]} ಆಫ್‌ಲೈನ್ POS ವ್ಯವಹಾರಗಳು Supabase ಸಿಂಕ್‌ಗಾಗಿ ಕಾಯುತ್ತಿವೆ.`],
    [/^Live Orders \((\d+)\)$/, m => `${language === "hi" ? "ऑनलाइन ऑर्डर" : "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು"} (${m[1]})`],
    [/^ONLINE ORDERS \((\d+)\)$/, m => `${language === "hi" ? "ऑनलाइन ऑर्डर" : "ಆನ್‌ಲೈನ್ ಆರ್ಡರ್‌ಗಳು"} (${m[1]})`],
    [/^(\d+) tokens remaining$/, m => language === "hi" ? `${m[1]} टोकन शेष` : `${m[1]} ಟೋಕನ್‌ಗಳು ಉಳಿದಿವೆ`],
    [/^(\d+) places remaining$/, m => language === "hi" ? `${m[1]} स्थान शेष` : `${m[1]} ಸ್ಥಳಗಳು ಉಳಿದಿವೆ`],
    [/^ · Event Code verified$/, () => language === "hi" ? " · कार्यक्रम कोड सत्यापित" : " · ಕಾರ್ಯಕ್ರಮ ಕೋಡ್ ಪರಿಶೀಲಿಸಲಾಗಿದೆ"],
    [/^(\d+) additional tokens? · $/, m => language === "hi" ? `${m[1]} अतिरिक्त टोकन · ` : `${m[1]} ಹೆಚ್ಚುವರಿ ಟೋಕನ್‌ಗಳು · `],
    [/^Availability refreshing$/, () => language === "hi" ? "उपलब्धता रीफ़्रेश हो रही है" : "ಲಭ್ಯತೆ ರಿಫ್ರೆಶ್ ಆಗುತ್ತಿದೆ"],
    [/^Open (.+) menu$/, m => language === "hi" ? `${m[1]} का मेनू खोलें` : `${m[1]} ಮೆನು ತೆರೆಯಿರಿ`],
    [/^Add one (.+)$/, m => language === "hi" ? `${m[1]} की एक मात्रा बढ़ाएँ` : `${m[1]} ಒಂದನ್ನು ಸೇರಿಸಿ`],
    [/^Remove one (.+)$/, m => language === "hi" ? `${m[1]} की एक मात्रा घटाएँ` : `${m[1]} ಒಂದನ್ನು ತೆಗೆದುಹಾಕಿ`],
    [/^Add one quoted (.+)$/, m => language === "hi" ? `कोटेशन में ${m[1]} की मात्रा बढ़ाएँ` : `ಉಲ್ಲೇಖದಲ್ಲಿ ${m[1]} ಪ್ರಮಾಣ ಹೆಚ್ಚಿಸಿ`],
    [/^Remove one quoted (.+)$/, m => language === "hi" ? `कोटेशन में ${m[1]} की मात्रा घटाएँ` : `ಉಲ್ಲೇಖದಲ್ಲಿ ${m[1]} ಪ್ರಮಾಣ ಕಡಿಮೆ ಮಾಡಿ`],
    [/^(\d+) places remain available\.$/, m => language === "hi" ? `${m[1]} स्थान उपलब्ध हैं।` : `${m[1]} ಸ್ಥಳಗಳು ಲಭ್ಯವಿವೆ.`],
    [/^(\d+) pending$/, m => language === "hi" ? `${m[1]} लंबित` : `${m[1]} ಬಾಕಿ`],
    [/^(\d+) quotations due$/, m => language === "hi" ? `${m[1]} कोटेशन देना बाकी` : `${m[1]} ಉಲ್ಲೇಖ ಬಾಕಿ`],
    [/^(\d+) approved to publish$/, m => language === "hi" ? `${m[1]} प्रकाशन के लिए मंज़ूर` : `${m[1]} ಪ್ರಕಟಣೆಗೆ ಅನುಮೋದಿತ`],
    [/^(\d+) items · (\d+) total$/, m => language === "hi" ? `${m[1]} चीज़ें · कुल ${m[2]}` : `${m[1]} ಪದಾರ್ಥಗಳು · ಒಟ್ಟು ${m[2]}`],
    [/^No events for (.+) yet\.$/, m => language === "hi" ? `${m[1]} के लिए अभी कोई कार्यक्रम नहीं है।` : `${m[1]} ಗಾಗಿ ಇನ್ನೂ ಯಾವುದೇ ಕಾರ್ಯಕ್ರಮಗಳಿಲ್ಲ.`],
    [/^This event will be sent privately to (.+)\. It becomes visible to users after approval and publication\.$/, m => language === "hi" ? `यह कार्यक्रम निजी रूप से ${m[1]} को भेजा जाएगा। मंज़ूरी और प्रकाशन के बाद उपयोगकर्ताओं को दिखाई देगा।` : `ಈ ಕಾರ್ಯಕ್ರಮವನ್ನು ಖಾಸಗಿಯಾಗಿ ${m[1]} ಗೆ ಕಳುಹಿಸಲಾಗುತ್ತದೆ. ಅನುಮೋದಿಸಿ ಪ್ರಕಟಿಸಿದ ನಂತರ ಬಳಕೆದಾರರಿಗೆ ಕಾಣಿಸುತ್ತದೆ.`],
    [/^Event request sent to (.+)\. Event Code: (\d+)\. The canteen will review the request and send a quotation\.$/, m => language === "hi" ? `${m[1]} को कार्यक्रम अनुरोध भेजा गया। कार्यक्रम कोड: ${m[2]}। कैंटीन अनुरोध देखकर कोटेशन भेजेगी।` : `${m[1]} ಗೆ ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ. ಕಾರ್ಯಕ್ರಮ ಕೋಡ್: ${m[2]}. ಕ್ಯಾಂಟೀನ್ ಪರಿಶೀಲಿಸಿ ಉಲ್ಲೇಖ ಕಳುಹಿಸುತ್ತದೆ.`],
    [/^Additional capacity request sent\. Proposed capacity: (\d+)\.$/, m => language === "hi" ? `अतिरिक्त क्षमता का अनुरोध भेजा गया। प्रस्तावित क्षमता: ${m[1]}।` : `ಹೆಚ್ಚುವರಿ ಸಾಮರ್ಥ್ಯದ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ. ಪ್ರಸ್ತಾಪಿತ ಸಾಮರ್ಥ್ಯ: ${m[1]}.`],
    [/^(\d+) additional event tokens approved and issued\.$/, m => language === "hi" ? `${m[1]} अतिरिक्त कार्यक्रम टोकन मंज़ूर करके जारी किए गए।` : `${m[1]} ಹೆಚ್ಚುವರಿ ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್‌ಗಳನ್ನು ಅನುಮೋದಿಸಿ ನೀಡಲಾಗಿದೆ.`],
    [/^Token (.+) verified and marked served\.$/, m => language === "hi" ? `टोकन ${m[1]} सत्यापित करके परोसा हुआ दर्ज किया गया।` : `ಟೋಕನ್ ${m[1]} ಪರಿಶೀಲಿಸಿ ವಿತರಿಸಲಾಗಿದೆ ಎಂದು ಗುರುತಿಸಲಾಗಿದೆ.`],
    [/^Quotation sent to Faculty\. Estimated budget: ₹(.+)\.$/, m => language === "hi" ? `संकाय को कोटेशन भेजा गया। अनुमानित बजट: ₹${m[1]}।` : `ಅಧ್ಯಾಪಕರಿಗೆ ಉಲ್ಲೇಖ ಕಳುಹಿಸಲಾಗಿದೆ. ಅಂದಾಜು ಬಜೆಟ್: ₹${m[1]}.`],
    [/^Event published\. Students can now generate event tokens\.$/, () => language === "hi" ? "कार्यक्रम प्रकाशित हुआ। अब छात्र कार्यक्रम टोकन बना सकते हैं।" : "ಕಾರ್ಯಕ್ರಮ ಪ್ರಕಟಿಸಲಾಗಿದೆ. ಈಗ ವಿದ್ಯಾರ್ಥಿಗಳು ಕಾರ್ಯಕ್ರಮದ ಟೋಕನ್ ಪಡೆಯಬಹುದು."],
    [/^Event accepted\. Confirm quantities and prices, then publish it\.$/, () => language === "hi" ? "कार्यक्रम स्वीकार किया गया। मात्रा और कीमत तय करके प्रकाशित करें।" : "ಕಾರ್ಯಕ್ರಮ ಸ್ವೀಕರಿಸಲಾಗಿದೆ. ಪ್ರಮಾಣ ಮತ್ತು ಬೆಲೆ ದೃಢಪಡಿಸಿ ಪ್ರಕಟಿಸಿ."],
    [/^Quotation approved\. The canteen can now confirm and publish the event\.$/, () => language === "hi" ? "कोटेशन मंज़ूर हुआ। अब कैंटीन कार्यक्रम की पुष्टि करके प्रकाशित कर सकती है।" : "ಉಲ್ಲೇಖ ಅನುಮೋದಿಸಲಾಗಿದೆ. ಈಗ ಕ್ಯಾಂಟೀನ್ ಕಾರ್ಯಕ್ರಮ ದೃಢಪಡಿಸಿ ಪ್ರಕಟಿಸಬಹುದು."],
    [/^Change request sent to the canteen\.$/, () => language === "hi" ? "बदलाव का अनुरोध कैंटीन को भेजा गया।" : "ಬದಲಾವಣೆಯ ವಿನಂತಿಯನ್ನು ಕ್ಯಾಂಟೀನ್‌ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ."],
    [/^Faculty requested \+(\d+) tokens\. Proposed capacity: (\d+)\. Currently approved: (\d+)\. Tokens issued: (\d+)\. Remaining: (\d+)\.$/, m => language === "hi" ? `संकाय ने +${m[1]} टोकन माँगे। प्रस्तावित क्षमता: ${m[2]}। अभी मंज़ूर: ${m[3]}। जारी टोकन: ${m[4]}। शेष: ${m[5]}।` : `ಅಧ್ಯಾಪಕರು +${m[1]} ಟೋಕನ್ ಕೇಳಿದ್ದಾರೆ. ಪ್ರಸ್ತಾಪಿತ ಸಾಮರ್ಥ್ಯ: ${m[2]}. ಈಗ ಅನುಮೋದಿತ: ${m[3]}. ನೀಡಿದ ಟೋಕನ್‌ಗಳು: ${m[4]}. ಉಳಿದಿವೆ: ${m[5]}.`],
    [/^Could not verify this token request\.$/, () => language === "hi" ? "इस टोकन अनुरोध की पुष्टि नहीं हो सकी।" : "ಈ ಟೋಕನ್ ವಿನಂತಿಯನ್ನು ಪರಿಶೀಲಿಸಲಾಗಲಿಲ್ಲ."],
    [/^CANTEEN DASHBOARD · (.+)$/, m => `${dict["CANTEEN DASHBOARD"]} · ${m[1]}`],
    [/^Menu \((\d+)\)$/, m => `${dict.Menu} (${m[1]})`],
    [/^Live Orders \((\d+)\)$/, m => `${dict["Live Orders"]} (${m[1]})`],
    [/^Mark (.+)$/, m => `${language === "hi" ? "चिह्नित करें" : "ಗುರುತಿಸಿ"} ${translateDashboardText(m[1]!, language)}`],
    [/^Add (.+)$/, m => `${language === "hi" ? "जोड़ें" : "ಸೇರಿಸಿ"} ${m[1]}`],
    [/^Only (\d+) left$/, m => language === "hi" ? `केवल ${m[1]} बचे` : `ಇನ್ನೂ ${m[1]} ಮಾತ್ರ`],
    [/^Collect ₹(\d+) at counter$/, m => language === "hi" ? `काउंटर पर ₹${m[1]} लें` : `ಕೌಂಟರ್‌ನಲ್ಲಿ ₹${m[1]} ಸಂಗ್ರಹಿಸಿ`],
    [/^(.+) hasn't published its menu yet\. It will appear here live as soon as it does\.$/, m => language === "hi" ? `${m[1]} ने अभी मेन्यू प्रकाशित नहीं किया है। प्रकाशित होते ही यह यहां दिखेगा।` : `${m[1]} ಇನ್ನೂ ಮೆನು ಪ್ರಕಟಿಸಿಲ್ಲ. ಪ್ರಕಟಿಸಿದ ತಕ್ಷಣ ಇಲ್ಲಿ ಕಾಣುತ್ತದೆ.`],
    [/^Remove (.+)\?$/, m => language === "hi" ? `${m[1]} हटाएं?` : `${m[1]} ತೆಗೆದುಹಾಕಬೇಕೇ?`],
    [/^(.+) cancelled — refund started\.$/, m => language === "hi" ? `${m[1]} रद्द — रिफंड शुरू हुआ।` : `${m[1]} ರದ್ದು — ಮರುಪಾವತಿ ಪ್ರಾರಂಭವಾಗಿದೆ.`],
    [/^Hi, (.+) 👋$/, m => language === "hi" ? `नमस्ते, ${m[1]} 👋` : `ನಮಸ್ಕಾರ, ${m[1]} 👋`],
    [/^(.+) is under maintenance and isn't accepting orders right now\.$/, m => language === "hi" ? `${m[1]} रखरखाव में है और अभी ऑर्डर नहीं ले रही।` : `${m[1]} ನಿರ್ವಹಣೆಯಲ್ಲಿದೆ ಮತ್ತು ಈಗ ಆರ್ಡರ್ ಸ್ವೀಕರಿಸುತ್ತಿಲ್ಲ.`],
    [/^(\d+) items?$/, m => language === "hi" ? `${m[1]} आइटम` : `${m[1]} ಐಟಂ`],
    [/^View cart · ₹(\d+)$/, m => language === "hi" ? `टोकरी देखें · ₹${m[1]}` : `ಕಾರ್ಟ್ ನೋಡಿ · ₹${m[1]}`],
    [/^Pay ₹(\d+) now$/, m => language === "hi" ? `₹${m[1]} अभी भुगतान करें` : `₹${m[1]} ಈಗ ಪಾವತಿಸಿ`],
    [/^Pay ₹(\d+)$/, m => language === "hi" ? `₹${m[1]} भुगतान करें` : `₹${m[1]} ಪಾವತಿಸಿ`],
    [/^Place order · ₹(\d+)$/, m => language === "hi" ? `ऑर्डर करें · ₹${m[1]}` : `ಆರ್ಡರ್ ಮಾಡಿ · ₹${m[1]}`],
    [/^Free access active · (\d+) (day|days) left$/, m => language === "hi" ? `मुफ़्त सुविधा सक्रिय · ${m[1]} दिन शेष` : `ಉಚಿತ ಪ್ರವೇಶ ಸಕ್ರಿಯ · ${m[1]} ದಿನ ಬಾಕಿ`],
    [/^(.+) · planned (\d+)$/, m => `${m[1]} · ${language === "hi" ? "नियोजित" : "ಯೋಜಿತ"} ${m[2]}`],
    [/^(.+) event logo$/, m => `${m[1]} · ${language === "hi" ? "कार्यक्रम का लोगो" : "ಕಾರ್ಯಕ್ರಮದ ಲೋಗೋ"}`],
    [/^The event request was sent, but the logo could not be saved: (.+)$/, m => `${language === "hi" ? "कार्यक्रम अनुरोध भेजा गया, लेकिन लोगो सहेजा नहीं जा सका" : "ಕಾರ್ಯಕ್ರಮದ ವಿನಂತಿ ಕಳುಹಿಸಲಾಗಿದೆ, ಆದರೆ ಲೋಗೋ ಉಳಿಸಲಾಗಲಿಲ್ಲ"}: ${m[1]}`],
  ];
  for (const [pattern, render] of patterns) { const found = input.match(pattern); if (found) return render(found); }
  return input;
}

const originalText = new WeakMap<Node, string>();
const lastText = new WeakMap<Node, string>();
const originalAttributes = new WeakMap<Element, Map<string, string>>();
const lastAttributes = new WeakMap<Element, Map<string, string>>();

/** Translates visible dashboard copy while keeping dynamic food and canteen content intact. */
export function localizeDashboard(root: HTMLElement, language: DashboardLanguage) {
  root.ownerDocument.documentElement.lang = language;
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement?.closest("[data-no-translate],script,style")) return;
      const current = node.nodeValue ?? "";
      const previous = lastText.get(node);
      if (!originalText.has(node) || (previous !== undefined && current !== previous)) originalText.set(node, current);
      const translated = translateDashboardText(originalText.get(node) ?? current, language);
      lastText.set(node, translated);
      if (current !== translated) node.nodeValue = translated;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const element = node as HTMLElement;
    if (element.matches("[data-no-translate],script,style")) return;
    let originals = originalAttributes.get(element);
    if (!originals) { originals = new Map(); originalAttributes.set(element, originals); }
    let translatedAttributes = lastAttributes.get(element);
    if (!translatedAttributes) { translatedAttributes = new Map(); lastAttributes.set(element, translatedAttributes); }
    for (const attribute of ["placeholder", "aria-label", "title", "alt"]) {
      if (!element.hasAttribute(attribute)) continue;
      const current = element.getAttribute(attribute) ?? "";
      const previous = translatedAttributes.get(attribute);
      if (!originals.has(attribute) || (previous !== undefined && current !== previous)) originals.set(attribute, current);
      const translated = translateDashboardText(originals.get(attribute) ?? current, language);
      translatedAttributes.set(attribute, translated);
      if (current !== translated) element.setAttribute(attribute, translated);
    }
    Array.from(element.childNodes).forEach(visit);
  };
  visit(root);
  const observer = new MutationObserver(records => records.forEach(record => {
    if (record.type === "childList") record.addedNodes.forEach(visit);
    else if (record.type === "characterData" || record.type === "attributes") visit(record.target);
  }));
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title", "alt"] });
  return () => observer.disconnect();
}

export function LanguageSelect({ language, onChange, className = "" }: { language: DashboardLanguage; onChange: (value: DashboardLanguage) => void; className?: string }) {
  return <select value={language} onChange={event => onChange(event.target.value as DashboardLanguage)} aria-label="Language" className={`w-[104px] shrink-0 rounded-full border border-border bg-background px-2 py-2 text-xs text-muted-foreground outline-none focus:border-primary sm:w-auto sm:max-w-[42vw] sm:px-3 ${className}`}>
    {DASHBOARD_LANGUAGES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}

export function useDashboardLanguage(userId: string | null | undefined) {
  const [language, setLanguage] = useState<DashboardLanguage>(readStoredDashboardLanguage);
  const [loadedFor, setLoadedFor] = useState<string | null>(null);
  const languageChangeVersion = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    if (!userId) { setLanguage(readStoredDashboardLanguage()); setLoadedFor(null); return; }
    let alive = true;
    const loadVersion = languageChangeVersion.current;
    setLanguage(readStoredDashboardLanguage());
    void (async () => {
      try {
        const { data } = await supabase.from("user_language_preferences").select("language").eq("user_id", userId).maybeSingle();
        if (!alive) return;
        if (loadVersion === languageChangeVersion.current && (data?.language === "en" || data?.language === "hi" || data?.language === "kn")) {
          setLanguage(data.language);
          try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, data.language); } catch { /* Optional browser cache only. */ }
        }
      } catch (error) {
        // Keep the dashboard usable with English if the preference query or client is unavailable.
        console.error("Could not load dashboard language preference", error);
      } finally {
        if (alive) setLoadedFor(userId);
      }
    })();
    return () => { alive = false; };
  }, [userId]);
  const saveLanguage = useCallback(async (value: DashboardLanguage) => {
    languageChangeVersion.current += 1;
    setLanguage(value);
    try { window.localStorage.setItem(LANGUAGE_STORAGE_KEY, value); } catch { /* Keep the in-memory selection. */ }
    if (!userId) return;
    const save = saveQueue.current.then(async () => {
      const { error } = await supabase.from("user_language_preferences").upsert({ user_id: userId, language: value, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) console.error("Could not save dashboard language preference", error.message);
    });
    saveQueue.current = save.catch((error) => { console.error("Could not save dashboard language preference", error); });
    await saveQueue.current;
  }, [userId]);
  return { language, saveLanguage, ready: !userId || loadedFor === userId };
}
