export type AssistantLanguage = "en" | "hi" | "kn";

type Topic = "subscription" | "features" | "fees" | "order" | "payment" | "event" | "cancel" | "refund" | "account" | "canteen" | "scanner" | "privacy" | "support";

const topicWords: Record<Topic, Record<AssistantLanguage, string[]>> = {
  subscription: {
    en: ["subscription", "subscribe", " plan", "plans", "renew", "₹39", "₹149", "₹799", "₹1,499"],
    hi: ["सब्सक्रिप्शन", "सदस्यता", "प्लान", "नवीनीकरण"],
    kn: ["ಚಂದಾದಾರಿಕೆ", "ಸಬ್‌ಸ್ಕ್ರಿಪ್ಶನ್", "ಪ್ಲಾನ್", "ನವೀಕರ"],
  },
  features: {
    en: ["features", "what can hungry", "what does hungry", "what is hungry z", "website do"],
    hi: ["फीचर", "सुविधा", "हंग्री ज़ेड क्या", "हंग्री जेड क्या"],
    kn: ["ವೈಶಿಷ್ಟ್ಯ", "ಸೌಲಭ್ಯ", "ಹಂಗ್ರಿ ಝೆಡ್ ಏನು", "ಹಂಗ್ರಿ ಜಡ್ ಏನು"],
  },
  fees: {
    en: ["fee", "platform charge", "platform fee", "service charge"],
    hi: ["फीस", "शुल्क", "प्लेटफॉर्म चार्ज"],
    kn: ["ಶುಲ್ಕ", "ಫೀ", "ಪ್ಲಾಟ್‌ಫಾರ್ಮ್ ಶುಲ್ಕ"],
  },
  event: {
    en: ["event", "token", "faculty", "participant", "qr", "capacity"],
    hi: ["कार्यक्रम", "इवेंट", "टोकन", "फैकल्टी", "प्रतिभागी", "क्षमता", "क्यूआर"],
    kn: ["ಕಾರ್ಯಕ್ರಮ", "ಈವೆಂಟ್", "ಟೋಕನ್", "ಉಪನ್ಯಾಸಕ", "ಭಾಗವಹಿಸುವ", "ಸಾಮರ್ಥ್ಯ", "ಕ್ಯೂಆರ್"],
  },
  cancel: {
    en: ["cancel", "cancellation"],
    hi: ["रद्द", "कैंसल", "रद्द करना"],
    kn: ["ರದ್ದು", "ಕ್ಯಾನ್ಸಲ್", "ರದ್ದು ಮಾಡುವುದು"],
  },
  payment: {
    en: ["payment", "pay", "razorpay", "upi", "charged", "money", "deducted"],
    hi: ["पेमेंट", "भुगतान", "पैसे", "यूपीआई", "कट", "रिफंड"],
    kn: ["ಪಾವತಿ", "ಹಣ", "ಯುಪಿಐ", "ಕಡಿತ", "ರಿಫಂಡ್"],
  },
  refund: {
    en: ["refund"],
    hi: ["रिफंड", "पैसे वापस"],
    kn: ["ಮರುಪಾವತಿ", "ಹಣ ಹಿಂದಿರುಗಿ"],
  },
  order: {
    en: ["order", "food", "menu", "dine", "parcel", "pickup", "pick up", "code"],
    hi: ["ऑर्डर", "आर्डर", "खाना", "मेन्यू", "भोजन", "पिकअप", "कोड"],
    kn: ["ಆರ್ಡರ್", "ಆಹಾರ", "ಮೆನು", "ಊಟ", "ಪಾರ್ಸೆಲ್", "ಪಿಕಪ್", "ಕೋಡ್"],
  },
  account: {
    en: ["account", "login", "log in", "sign up", "register", "password", "google"],
    hi: ["अकाउंट", "खाता", "लॉगिन", "लॉग इन", "साइन अप", "पासवर्ड", "गूगल"],
    kn: ["ಖಾತೆ", "ಲಾಗಿನ್", "ಸೈನ್ ಅಪ್", "ನೋಂದಣಿ", "ಪಾಸ್‌ವರ್ಡ್", "ಗೂಗಲ್"],
  },
  canteen: {
    en: ["canteen", "owner", "register a canteen", "canteen code", "owner id"],
    hi: ["कैंटीन", "कैंटीन कोड", "मालिक", "रजिस्टर", "पंजीकृत"],
    kn: ["ಕ್ಯಾಂಟೀನ್", "ಕ್ಯಾಂಟೀನ್ ಕೋಡ್", "ಮಾಲೀಕ", "ನೋಂದಾಯ", "ನೋಂದಣಿ"],
  },
  scanner: {
    en: ["scan", "scanner", "nutrition", "calorie", "photo", "hungry ai", "ai usage", "scan usage", "usage", "unlock"],
    hi: ["स्कैन", "पोषण", "कैलोरी", "फोटो", "hungry ai", "उपयोग", "15 ऑर्डर"],
    kn: ["ಸ್ಕ್ಯಾನ್", "ಪೌಷ್ಟಿಕಾಂಶ", "ಕ್ಯಾಲರಿ", "ಫೋಟೋ", "hungry ai", "ಬಳಕೆ", "15 ಆರ್ಡರ್"],
  },
  privacy: {
    en: ["privacy", "terms", "data", "personal information"],
    hi: ["प्राइवेसी", "गोपनीयता", "नियम", "डेटा", "जानकारी"],
    kn: ["ಗೌಪ್ಯತೆ", "ನಿಯಮಗಳು", "ಡೇಟಾ", "ಮಾಹಿತಿ"],
  },
  support: {
    en: ["help", "support", "contact", "email", "problem", "issue"],
    hi: ["मदद", "सहायता", "संपर्क", "ईमेल", "समस्या"],
    kn: ["ಸಹಾಯ", "ಬೆಂಬಲ", "ಸಂಪರ್ಕ", "ಇಮೇಲ್", "ಸಮಸ್ಯೆ"],
  },
};

const answers: Record<Topic, Record<AssistantLanguage, string>> = {
  subscription: {
    en: "Creating an account, logging in and browsing menus are free, and your first 3 orders need no plan. After that, students, faculty and guests need an active plan to place food orders, online or at the counter: Weekly ₹39, Monthly ₹149, Semester (6 months) ₹799 or Yearly ₹1,499. You pay once through Razorpay and it never renews by itself. Renew early and the new period starts when the current one ends. Plans and invoices are in Profile > My Subscription. Food is paid for separately with ₹0 platform fee, and canteen owners never pay a subscription. For a refund, use Request a refund in My Subscription, or email official@flamesone.com with your invoice, payment reference and reason.",
    hi: "खाता बनाना, लॉगिन करना और menu देखना मुफ़्त है, और पहले 3 orders के लिए plan नहीं चाहिए। उसके बाद Student, Faculty और Guest को online या counter पर food order करने के लिए active plan चाहिए: Weekly ₹39, Monthly ₹149, Semester (6 महीने) ₹799 या Yearly ₹1,499। भुगतान Razorpay से एक बार होता है और plan अपने आप renew नहीं होता। पहले renew करने पर नई अवधि मौजूदा अवधि खत्म होने पर शुरू होती है। Plans और invoices Profile > My Subscription में हैं। खाने का भुगतान अलग है और platform fee ₹0 है। कैंटीन मालिकों के लिए कोई subscription शुल्क नहीं है। रिफंड के सवाल के लिए invoice number के साथ official@flamesone.com पर लिखें।",
    kn: "ಖಾತೆ ತೆರೆಯುವುದು, ಲಾಗಿನ್ ಮತ್ತು menu ನೋಡುವುದು ಉಚಿತ, ಮೊದಲ 3 orders ಗೆ plan ಬೇಡ. ನಂತರ Online ಅಥವಾ counter ನಲ್ಲಿ ಆಹಾರ ಆರ್ಡರ್ ಮಾಡಲು Student, Faculty ಮತ್ತು Guest ಗೆ active plan ಬೇಕು: Weekly ₹39, Monthly ₹149, Semester (6 ತಿಂಗಳು) ₹799 ಅಥವಾ Yearly ₹1,499. Razorpay ಮೂಲಕ ಒಮ್ಮೆ ಪಾವತಿಸುತ್ತೀರಿ; plan ತಾನಾಗಿಯೇ renew ಆಗುವುದಿಲ್ಲ. ಮೊದಲೇ renew ಮಾಡಿದರೆ ಈಗಿನ ಅವಧಿ ಮುಗಿದ ನಂತರ ಹೊಸ ಅವಧಿ ಆರಂಭವಾಗುತ್ತದೆ. Plans ಮತ್ತು invoices Profile > My Subscription ನಲ್ಲಿವೆ. ಆಹಾರದ ಹಣ ಪ್ರತ್ಯೇಕ, platform fee ₹0. ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರಿಗೆ subscription ಶುಲ್ಕವಿಲ್ಲ. ಮರುಪಾವತಿ ಪ್ರಶ್ನೆಗೆ invoice number ನೊಂದಿಗೆ official@flamesone.com ಗೆ ಬರೆಯಿರಿ.",
  },
  features: {
    en: "HUNGRY Z brings participating campus canteens online: users can browse live menus, order and track pickup, choose available payment methods, and get refund updates. Faculty can coordinate food for events, and join published events with capacity-limited tokens. Canteen owners manage menus, order fulfilment and event serving. Your first 3 orders are free of a plan; after that you need an active subscription. The website help chat answers common questions locally.",
    hi: "HUNGRY Z में कैंपस कैंटीन के live menus देखना, खाना ऑर्डर और pickup track करना, उपलब्ध भुगतान चुनना और पात्र refund माँगना शामिल है। फैकल्टी कार्यक्रमों के लिए भोजन का समन्वय कर सकती है और प्रकाशित कार्यक्रम में क्षमता-सीमित token से भाग ले सकते हैं। कैंटीन मालिक menu, order और event serving संभालते हैं। पहले 3 orders के बाद active subscription चाहिए। वेबसाइट चैट सामान्य सवालों के जवाब यहीं देती है।",
    kn: "HUNGRY Z ಮೂಲಕ ಭಾಗವಹಿಸುವ ಕ್ಯಾಂಪಸ್ ಕ್ಯಾಂಟೀನ್‌ಗಳ live menu ನೋಡಬಹುದು, ಆಹಾರ ಆರ್ಡರ್ ಮಾಡಿ pickup ಸ್ಥಿತಿ ಪರಿಶೀಲಿಸಬಹುದು, ಲಭ್ಯ ಪಾವತಿ ಆಯ್ಕೆಮಾಡಬಹುದು ಮತ್ತು ಅರ್ಹ ಮರುಪಾವತಿ ಕೇಳಬಹುದು. ಉಪನ್ಯಾಸಕರು ಕಾರ್ಯಕ್ರಮದ ಆಹಾರವನ್ನು ಸಂಯೋಜಿಸಬಹುದು ಮತ್ತು ಪ್ರಕಟಿತ ಕಾರ್ಯಕ್ರಮಕ್ಕೆ ಸಾಮರ್ಥ್ಯ-ಮಿತಿಯ token ಮೂಲಕ ಭಾಗವಹಿಸಬಹುದು. ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರು menu, order ಮತ್ತು event serving ನಿರ್ವಹಿಸುತ್ತಾರೆ. ಮೊದಲ 3 orders ನಂತರ active subscription ಬೇಕು. ವೆಬ್‌ಸೈಟ್ ಚಾಟ್ ಸಾಮಾನ್ಯ ಪ್ರಶ್ನೆಗಳಿಗೆ ಇಲ್ಲಿಯೇ ಉತ್ತರಿಸುತ್ತದೆ.",
  },
  fees: {
    en: "The HUNGRY Z platform fee is ₹0 on every food order. After your first 3 orders you need an active subscription, which is paid separately. The canteen's listed item prices and any clearly shown order charges still apply; review the checkout total before placing an order.",
    hi: "वेबसाइट पर हर food order के लिए HUNGRY Z platform fee ₹0 है। पहले 3 orders के बाद active subscription चाहिए, जिसका भुगतान अलग है। कैंटीन के item prices और स्पष्ट रूप से दिखाए गए अन्य order charges लागू हो सकते हैं; ऑर्डर से पहले checkout total देखें।",
    kn: "ಪ್ರತಿ ಆಹಾರ ಆರ್ಡರ್‌ಗೆ HUNGRY Z platform fee ₹0. ಮೊದಲ 3 orders ನಂತರ active subscription ಬೇಕು; ಅದನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ಪಾವತಿಸಬೇಕು. ಕ್ಯಾಂಟೀನ್‌ನ ಐಟಂ ಬೆಲೆಗಳು ಮತ್ತು ಸ್ಪಷ್ಟವಾಗಿ ತೋರಿಸಿದ ಇತರ order charges ಅನ್ವಯಿಸಬಹುದು; ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು checkout total ಪರಿಶೀಲಿಸಿ.",
  },
  order: {
    en: "Sign in or create an account, enter your participating canteen's 7-character code, choose available food and quantities, then select Dine In or Parcel. Both order types show currently available payment options, including UPI / online payment or Pay at Counter. Track the order in Orders and show its 4-digit collection code at the listed counter when it is ready.",
    hi: "साइन इन करें या खाता बनाएँ, अपनी कैंटीन का 7-अक्षर वाला कोड डालें, उपलब्ध खाना और मात्रा चुनें, फिर Dine In या Parcel चुनें। दोनों ऑर्डर प्रकारों में उपलब्ध भुगतान विकल्प दिखते हैं: काउंटर पर भुगतान या, सक्षम होने पर, UPI / ऑनलाइन भुगतान। ऑर्डर को Orders में देखें और तैयार होने पर बताए गए काउंटर पर 4-अंकों का कलेक्शन कोड दिखाएँ।",
    kn: "ಸೈನ್ ಇನ್ ಮಾಡಿ ಅಥವಾ ಖಾತೆ ತೆರೆಯಿರಿ, ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್‌ನ 7 ಅಕ್ಷರಗಳ ಕೋಡ್ ನಮೂದಿಸಿ, ಲಭ್ಯವಿರುವ ಆಹಾರ ಮತ್ತು ಪ್ರಮಾಣ ಆಯ್ಕೆಮಾಡಿ, ನಂತರ Dine In ಅಥವಾ Parcel ಆರಿಸಿ. Dine In ಮತ್ತು Parcel ಎರಡಕ್ಕೂ ಲಭ್ಯವಿರುವ UPI / ಆನ್‌ಲೈನ್ ಅಥವಾ ಕೌಂಟರ್ ಪಾವತಿ ಆಯ್ಕೆಗಳು ಕಾಣುತ್ತವೆ. Orders ನಲ್ಲಿ ಸ್ಥಿತಿ ನೋಡಿ, ಸಿದ್ಧವಾದಾಗ ಸೂಚಿಸಿದ ಕೌಂಟರ್‌ನಲ್ಲಿ 4 ಅಂಕಿಯ ಸಂಗ್ರಹ ಕೋಡ್ ತೋರಿಸಿ.",
  },
  payment: {
    en: "Dine In and Parcel can both be paid with UPI through Razorpay or at the counter. With Pay at Counter, your order is held for 10 minutes; your food is prepared after the canteen confirms the payment, and an unpaid order is cancelled automatically. Online payments count as paid only after HUNGRY Z verifies provider confirmation. If money was deducted but the order still looks unpaid, don't pay again; contact official@flamesone.com with your Order ID and payment reference.",
    hi: "Dine In और Parcel दोनों का भुगतान Razorpay से UPI द्वारा या काउंटर पर हो सकता है। Pay at Counter में ऑर्डर 10 मिनट तक रखा जाता है; कैंटीन के पुष्टि करने पर ही खाना बनता है, और भुगतान न होने पर ऑर्डर अपने आप रद्द हो जाता है। ऑनलाइन भुगतान को HUNGRY Z द्वारा प्रदाता की पुष्टि जाँचने के बाद ही Paid माना जाता है। पैसे कटे हों लेकिन ऑर्डर unpaid दिखे तो दोबारा भुगतान न करें; Order ID और भुगतान संदर्भ के साथ official@flamesone.com पर लिखें।",
    kn: "Dine In ಮತ್ತು Parcel ಎರಡಕ್ಕೂ Razorpay ಮೂಲಕ UPI ಅಥವಾ ಕೌಂಟರ್‌ನಲ್ಲಿ ಪಾವತಿಸಬಹುದು. Pay at Counter ನಲ್ಲಿ ಆರ್ಡರ್ ಅನ್ನು 10 ನಿಮಿಷ ಇಡಲಾಗುತ್ತದೆ; ಕ್ಯಾಂಟೀನ್ ದೃಢೀಕರಿಸಿದ ನಂತರವೇ ಆಹಾರ ತಯಾರಾಗುತ್ತದೆ, ಪಾವತಿಯಾಗದಿದ್ದರೆ ಆರ್ಡರ್ ತಾನಾಗಿಯೇ ರದ್ದಾಗುತ್ತದೆ. ಪಾವತಿ ಸೇವೆಯ ದೃಢೀಕರಣವನ್ನು HUNGRY Z ಪರಿಶೀಲಿಸಿದ ನಂತರವೇ ಆನ್‌ಲೈನ್ ಪಾವತಿ Paid ಆಗುತ್ತದೆ. ಹಣ ಕಡಿತವಾಗಿ ಆರ್ಡರ್ unpaid ಎಂದು ಕಂಡರೆ ಮತ್ತೆ ಪಾವತಿಸಬೇಡಿ; Order ID ಮತ್ತು ಪಾವತಿ ವಿವರಗಳೊಂದಿಗೆ official@flamesone.com ಗೆ ಬರೆಯಿರಿ.",
  },
  event: {
    en: "Faculty submit event details, expected participants, food quantities and optional instructions. The canteen answers with one quotation; faculty can request changes or confirm it. Confirming publishes the event at once and creates its 7-digit access code. A canteen can also publish its own events. Students, faculty and guests of that canteen can see published events; they enter the event code and generate one four-digit token, while capacity remains. Event tokens are for participation and do not use the normal food cart or checkout.",
    hi: "फैकल्टी कार्यक्रम का विवरण, प्रतिभागियों की संख्या, खाने की मात्रा और वैकल्पिक निर्देश भेजते हैं। कैंटीन एक कोटेशन भेजती है; फैकल्टी बदलाव माँग सकती है या उसकी पुष्टि कर सकती है। पुष्टि करते ही कार्यक्रम प्रकाशित हो जाता है और उसका 7-अंकों का कोड बन जाता है। कैंटीन अपना कार्यक्रम भी प्रकाशित कर सकती है। प्रकाशित कार्यक्रम उस कैंटीन के छात्रों, फैकल्टी और मेहमानों को दिखते हैं; वे कोड डालकर एक 4-अंकों का टोकन बना सकते हैं, जब तक क्षमता उपलब्ध है। यह भागीदारी टोकन है; इसमें सामान्य फूड कार्ट या checkout नहीं होता।",
    kn: "ಉಪನ್ಯಾಸಕರು ಕಾರ್ಯಕ್ರಮದ ವಿವರ, ನಿರೀಕ್ಷಿತ ಭಾಗವಹಿಸುವವರ ಸಂಖ್ಯೆ, ಆಹಾರದ ಪ್ರಮಾಣ ಮತ್ತು ಐಚ್ಛಿಕ ಸೂಚನೆಗಳನ್ನು ಕಳುಹಿಸುತ್ತಾರೆ. ಕ್ಯಾಂಟೀನ್ ಒಂದು ಕೊಟೇಶನ್ ಕಳುಹಿಸುತ್ತದೆ; ಉಪನ್ಯಾಸಕರು ಬದಲಾವಣೆ ಕೇಳಬಹುದು ಅಥವಾ ಅದನ್ನು ದೃಢೀಕರಿಸಬಹುದು. ದೃಢೀಕರಿಸಿದ ತಕ್ಷಣ ಕಾರ್ಯಕ್ರಮ ಪ್ರಕಟವಾಗುತ್ತದೆ ಮತ್ತು ಅದರ 7 ಅಂಕಿಯ ಕೋಡ್ ರಚನೆಯಾಗುತ್ತದೆ. ಕ್ಯಾಂಟೀನ್ ತನ್ನದೇ ಕಾರ್ಯಕ್ರಮವನ್ನೂ ಪ್ರಕಟಿಸಬಹುದು. ಪ್ರಕಟವಾದ ಕಾರ್ಯಕ್ರಮಗಳು ಆ ಕ್ಯಾಂಟೀನ್‌ನ ವಿದ್ಯಾರ್ಥಿಗಳು, ಉಪನ್ಯಾಸಕರು ಮತ್ತು ಅತಿಥಿಗಳಿಗೆ ಕಾಣುತ್ತವೆ; ಅವರು ಕೋಡ್ ನಮೂದಿಸಿ ಒಂದು 4 ಅಂಕಿಯ ಟೋಕನ್ ಪಡೆಯಬಹುದು; ಸಾಮರ್ಥ್ಯ ಉಳಿದಿರಬೇಕು. ಇದು ಭಾಗವಹಿಸುವಿಕೆಯ ಟೋಕನ್; ಸಾಮಾನ್ಯ ಆಹಾರ ಕಾರ್ಟ್ ಅಥವಾ checkout ಬಳಸುವುದಿಲ್ಲ.",
  },
  cancel: {
    en: "An online order that is still waiting for payment can be cancelled from its order details. Once payment is successful, neither you nor the canteen can cancel it directly. For an exceptional refund request, email official@flamesone.com with your Order ID, downloaded invoice, payment reference and reason.",
    hi: "भुगतान की प्रतीक्षा कर रहा online order उसके विवरण से रद्द किया जा सकता है। भुगतान सफल होने के बाद आप या कैंटीन उसे सीधे रद्द नहीं कर सकते। विशेष रिफंड अनुरोध के लिए Order ID, डाउनलोड किया invoice, payment reference और कारण के साथ official@flamesone.com पर लिखें।",
    kn: "ಪಾವತಿಗಾಗಿ ಕಾಯುತ್ತಿರುವ online order ಅನ್ನು ಅದರ ವಿವರಗಳಿಂದ ರದ್ದುಮಾಡಬಹುದು. ಪಾವತಿ ಯಶಸ್ವಿಯಾದ ನಂತರ ನೀವು ಅಥವಾ ಕ್ಯಾಂಟೀನ್ ಅದನ್ನು ನೇರವಾಗಿ ರದ್ದುಮಾಡಲಾಗದು. ವಿಶೇಷ ಮರುಪಾವತಿ ವಿನಂತಿಗೆ Order ID, ಡೌನ್‌ಲೋಡ್ ಮಾಡಿದ invoice, payment reference ಮತ್ತು ಕಾರಣದೊಂದಿಗೆ official@flamesone.com ಗೆ ಬರೆಯಿರಿ.",
  },
  refund: {
    en: "If the canteen does not confirm your food in time, your paid order is cancelled and a full refund request opens by itself. Uncollected orders are not refunded automatically. If something else went wrong, open the paid order and choose Request a refund, or email official@flamesone.com with your Order ID, downloaded invoice, payment reference and reason. A HUNGRY Z administrator reviews it and you are notified of the decision. An administrator then makes the approved refund through Razorpay to the original payment method, and you are told when it is completed. We aim to complete it within 1–5 business days, but Razorpay and your bank can take longer. It is shown as completed only after gateway confirmation. Your legal rights are not affected.",
    hi: "अगर कैंटीन समय पर खाना तैयार होने की पुष्टि नहीं करती, तो आपका paid order रद्द हो जाता है और पूरे रिफंड का अनुरोध अपने आप बन जाता है। न लिए गए ऑर्डर का रिफंड अपने आप नहीं होता। किसी और समस्या के लिए paid order खोलकर Request a refund चुनें, या Order ID, डाउनलोड किया invoice, payment reference और कारण के साथ official@flamesone.com पर ईमेल करें। HUNGRY Z का एडमिन इसकी समीक्षा करता है और आपको निर्णय बताया जाता है। मंज़ूरी के बाद एडमिन Razorpay से मूल भुगतान तरीके पर रिफंड करता है, और इसके पूरा होने पर आपको बताया जाता है। हम इसे 1–5 कार्यदिवस में पूरा करने का प्रयास करते हैं; Razorpay और बैंक को अधिक समय लग सकता है। यह गेटवे की पुष्टि के बाद ही पूरा दिखता है। आपके कानूनी अधिकार बने रहते हैं।",
    kn: "ಕ್ಯಾಂಟೀನ್ ಸಮಯಕ್ಕೆ ಆಹಾರ ಸಿದ್ಧವೆಂದು ದೃಢೀಕರಿಸದಿದ್ದರೆ, ನಿಮ್ಮ paid order ರದ್ದಾಗುತ್ತದೆ ಮತ್ತು ಪೂರ್ಣ ಮರುಪಾವತಿ ವಿನಂತಿ ತಾನಾಗಿಯೇ ತೆರೆಯುತ್ತದೆ. ಪಡೆಯದ ಆರ್ಡರ್‌ಗಳಿಗೆ ತಾನಾಗಿಯೇ ಮರುಪಾವತಿ ಆಗುವುದಿಲ್ಲ. ಬೇರೆ ಸಮಸ್ಯೆ ಇದ್ದರೆ paid order ತೆರೆದು Request a refund ಆಯ್ಕೆಮಾಡಿ, ಅಥವಾ Order ID, ಡೌನ್‌ಲೋಡ್ ಮಾಡಿದ invoice, payment reference ಮತ್ತು ಕಾರಣದೊಂದಿಗೆ official@flamesone.com ಗೆ ಇಮೇಲ್ ಮಾಡಿ. HUNGRY Z ಅಡ್ಮಿನ್ ಪರಿಶೀಲಿಸುತ್ತಾರೆ ಮತ್ತು ನಿರ್ಧಾರವನ್ನು ನಿಮಗೆ ತಿಳಿಸಲಾಗುತ್ತದೆ. ಅನುಮೋದನೆಯ ನಂತರ ಅಡ್ಮಿನ್ Razorpay ಮೂಲಕ ಮೂಲ ಪಾವತಿ ವಿಧಾನಕ್ಕೆ ಮರುಪಾವತಿ ಮಾಡುತ್ತಾರೆ. ಅದು ಪೂರ್ಣಗೊಂಡಾಗ ನಿಮಗೆ ತಿಳಿಸಲಾಗುತ್ತದೆ. 1–5 ಕೆಲಸದ ದಿನಗಳಲ್ಲಿ ಪೂರ್ಣಗೊಳಿಸಲು ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ; Razorpay ಮತ್ತು ಬ್ಯಾಂಕ್‌ಗೆ ಹೆಚ್ಚು ಸಮಯ ಬೇಕಾಗಬಹುದು. ಗೇಟ್‌ವೇ ದೃಢೀಕರಿಸಿದ ನಂತರವೇ ಪೂರ್ಣವೆಂದು ತೋರಿಸಲಾಗುತ್ತದೆ. ನಿಮ್ಮ ಕಾನೂನು ಹಕ್ಕುಗಳಿಗೆ ಧಕ್ಕೆ ಇಲ್ಲ.",
  },
  account: {
    en: "Choose Start Ordering, then create an account or log in with accurate details. Customer accounts can be for students, faculty or guests. Google sign-in is optional when it is shown. Use your own account and keep passwords, one-time codes and canteen owner access details private.",
    hi: "Start Ordering चुनें, फिर खाता बनाएं या लॉगिन करें और सही जानकारी भरें। ग्राहक खाता student, faculty या guest के लिए हो सकता है। Google sign-in दिखे तो वह वैकल्पिक है। अपना ही खाता इस्तेमाल करें और पासवर्ड, one-time code तथा कैंटीन owner access विवरण निजी रखें।",
    kn: "Start Ordering ಆಯ್ಕೆಮಾಡಿ, ನಂತರ ಖಾತೆ ರಚಿಸಿ ಅಥವಾ ಲಾಗಿನ್ ಮಾಡಿ ಸರಿಯಾದ ವಿವರಗಳನ್ನು ನಮೂದಿಸಿ. ಗ್ರಾಹಕ ಖಾತೆ student, faculty ಅಥವಾ guest ಗಾಗಿ ಇರಬಹುದು. Google sign-in ಕಾಣಿಸಿದರೆ ಅದು ಐಚ್ಛಿಕ. ನಿಮ್ಮದೇ ಖಾತೆ ಬಳಸಿ; ಪಾಸ್‌ವರ್ಡ್, one-time code ಮತ್ತು ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರ ಪ್ರವೇಶ ವಿವರಗಳನ್ನು ರಹಸ್ಯವಾಗಿಡಿ.",
  },
  canteen: {
    en: "Canteen owners can use Canteen Portal to submit institution, canteen, owner, business and supporting details for review. Approved canteens receive separate owner login details and a 7-character Canteen Code for customers. Contact official@flamesone.com if you need help with an application.",
    hi: "कैंटीन मालिक Canteen Portal से संस्थान, कैंटीन, मालिक, व्यवसाय और सहायक विवरण समीक्षा के लिए भेज सकते हैं। स्वीकृत कैंटीन को अलग owner login जानकारी और ग्राहकों के लिए 7-अक्षर का Canteen Code मिलता है। आवेदन सहायता के लिए official@flamesone.com पर लिखें।",
    kn: "ಕ್ಯಾಂಟೀನ್ ಮಾಲೀಕರು Canteen Portal ಮೂಲಕ ಸಂಸ್ಥೆ, ಕ್ಯಾಂಟೀನ್, ಮಾಲೀಕ, ವ್ಯವಹಾರ ಮತ್ತು ಸಹಾಯಕ ವಿವರಗಳನ್ನು ಪರಿಶೀಲನೆಗೆ ಕಳುಹಿಸಬಹುದು. ಅನುಮೋದಿತ ಕ್ಯಾಂಟೀನ್‌ಗಳಿಗೆ ಪ್ರತ್ಯೇಕ owner login ವಿವರಗಳು ಮತ್ತು ಗ್ರಾಹಕರಿಗಾಗಿ 7 ಅಕ್ಷರಗಳ Canteen Code ಸಿಗುತ್ತದೆ. ಅರ್ಜಿ ಸಹಾಯಕ್ಕೆ official@flamesone.com ಗೆ ಬರೆಯಿರಿ.",
  },
  scanner: {
    en: "HUNGRY AI is not available at the moment. For ingredients, allergies or dietary questions, ask your canteen directly before you order.",
    hi: "HUNGRY AI अभी उपलब्ध नहीं है। सामग्री, एलर्जी या आहार के सवाल order करने से पहले सीधे अपनी कैंटीन से पूछें।",
    kn: "HUNGRY AI ಸದ್ಯ ಲಭ್ಯವಿಲ್ಲ. ಪದಾರ್ಥಗಳು, ಅಲರ್ಜಿ ಅಥವಾ ಆಹಾರ ಕ್ರಮದ ಪ್ರಶ್ನೆಗಳನ್ನು ಆರ್ಡರ್ ಮಾಡುವ ಮೊದಲು ನೇರವಾಗಿ ನಿಮ್ಮ ಕ್ಯಾಂಟೀನ್ ಅನ್ನು ಕೇಳಿ.",
  },
  privacy: {
    en: "The Privacy Policy and Terms & Conditions are available at www.hungryz.in from the website footer, sign-up flow and dashboard profile. The policy explains account, order, payment, subscription, support and event information. You can email privacy questions or requests to official@flamesone.com.",
    hi: "Privacy Policy और Terms & Conditions www.hungryz.in पर website footer, sign-up और dashboard profile से उपलब्ध हैं। नीति में account, order, payment, subscription, support और event जानकारी समझाई गई है। गोपनीयता संबंधी सवाल या अनुरोध official@flamesone.com पर भेजें।",
    kn: "Privacy Policy ಮತ್ತು Terms & Conditions www.hungryz.in ನಲ್ಲಿ website footer, sign-up ಮತ್ತು dashboard profile ಮೂಲಕ ಲಭ್ಯವಿವೆ. ನೀತಿಯಲ್ಲಿ account, order, payment, subscription, support ಮತ್ತು event ಮಾಹಿತಿಯನ್ನು ವಿವರಿಸಲಾಗಿದೆ. ಗೌಪ್ಯತೆ ಪ್ರಶ್ನೆ ಅಥವಾ ವಿನಂತಿಗಾಗಿ official@flamesone.com ಗೆ ಬರೆಯಿರಿ.",
  },
  support: {
    en: "For account, order, payment, refund, event or privacy help, email official@flamesone.com. Include your Order ID and payment reference for payment problems. Never send a password, one-time code or full card details.",
    hi: "खाते, ऑर्डर, भुगतान, रिफंड, कार्यक्रम या गोपनीयता सहायता के लिए official@flamesone.com पर लिखें। भुगतान समस्या में Order ID और payment reference दें। पासवर्ड, one-time code या पूरे कार्ड विवरण कभी न भेजें।",
    kn: "ಖಾತೆ, ಆರ್ಡರ್, ಪಾವತಿ, ಮರುಪಾವತಿ, ಕಾರ್ಯಕ್ರಮ ಅಥವಾ ಗೌಪ್ಯತೆ ಸಹಾಯಕ್ಕೆ official@flamesone.com ಗೆ ಬರೆಯಿರಿ. ಪಾವತಿ ಸಮಸ್ಯೆಗಳಿಗೆ Order ID ಮತ್ತು payment reference ಸೇರಿಸಿ. ಪಾಸ್‌ವರ್ಡ್, one-time code ಅಥವಾ ಪೂರ್ಣ ಕಾರ್ಡ್ ವಿವರಗಳನ್ನು ಕಳುಹಿಸಬೇಡಿ.",
  },
};

const fallback: Record<AssistantLanguage, string> = {
  en: "I can help with HUNGRY Z features, platform fees, food orders, payments, accounts, canteens, faculty events, tokens, cancellations, refunds, subscriptions and privacy. Try asking about one of those, or email official@flamesone.com for personal help.",
  hi: "मैं HUNGRY Z की सुविधाओं, platform fee, food orders, payments, accounts, canteen, faculty events, tokens, cancellations, refunds, subscriptions और privacy में मदद कर सकता हूँ। इनमें से किसी विषय पर पूछें, या व्यक्तिगत सहायता के लिए official@flamesone.com पर लिखें।",
  kn: "HUNGRY Z ವೈಶಿಷ್ಟ್ಯಗಳು, platform fee, food orders, payments, accounts, canteen, faculty events, tokens, cancellations, refunds, subscriptions ಮತ್ತು privacy ಬಗ್ಗೆ ಸಹಾಯ ಮಾಡಬಹುದು. ಇವುಗಳಲ್ಲಿ ಯಾವುದಾದರೂ ವಿಷಯ ಕೇಳಿ ಅಥವಾ ವೈಯಕ್ತಿಕ ಸಹಾಯಕ್ಕೆ official@flamesone.com ಗೆ ಬರೆಯಿರಿ.",
};

export function getWebsiteAssistantAnswer(question: string, language: AssistantLanguage): string {
  const normalized = question.toLocaleLowerCase().normalize("NFC");
  const topicOrder: Topic[] = ["subscription", "event", "refund", "payment", "cancel", "fees", "canteen", "order", "account", "scanner", "privacy", "support", "features"];
  const matched = topicOrder.find((topic) =>
    Object.values(topicWords[topic]).some((words) => words.some((word) => normalized.includes(word.toLocaleLowerCase()))),
  );
  return matched ? answers[matched][language] : fallback[language];
}

export const assistantUiText: Record<AssistantLanguage, { title: string; subtitle: string; greeting: string; placeholder: string; send: string; close: string; open: string; language: string; error: string }> = {
  en: { title: "HUNGRY Z Help", subtitle: "Answers about the website", greeting: "Hi! Ask me about ordering, payments, events or your account.", placeholder: "Type your question…", send: "Send", close: "Close chat", open: "Ask HUNGRY Z", language: "Reply language", error: "I couldn't prepare an answer. Please try another HUNGRY Z question or contact official@flamesone.com." },
  hi: { title: "HUNGRY Z सहायता", subtitle: "वेबसाइट के बारे में जवाब", greeting: "नमस्ते! ऑर्डर, भुगतान, कार्यक्रम या खाते के बारे में पूछें।", placeholder: "अपना सवाल लिखें…", send: "भेजें", close: "चैट बंद करें", open: "HUNGRY Z से पूछें", language: "जवाब की भाषा", error: "जवाब तैयार नहीं हो सका। HUNGRY Z के बारे में दूसरा सवाल पूछें या official@flamesone.com पर संपर्क करें।" },
  kn: { title: "HUNGRY Z ಸಹಾಯ", subtitle: "ವೆಬ್‌ಸೈಟ್ ಕುರಿತು ಉತ್ತರಗಳು", greeting: "ನಮಸ್ಕಾರ! ಆರ್ಡರ್, ಪಾವತಿ, ಕಾರ್ಯಕ್ರಮ ಅಥವಾ ಖಾತೆ ಬಗ್ಗೆ ಕೇಳಿ.", placeholder: "ನಿಮ್ಮ ಪ್ರಶ್ನೆ ಬರೆಯಿರಿ…", send: "ಕಳುಹಿಸಿ", close: "ಚಾಟ್ ಮುಚ್ಚಿ", open: "HUNGRY Z ಅನ್ನು ಕೇಳಿ", language: "ಉತ್ತರದ ಭಾಷೆ", error: "ಉತ್ತರ ಸಿದ್ಧಪಡಿಸಲಾಗಲಿಲ್ಲ. HUNGRY Z ಕುರಿತು ಮತ್ತೊಂದು ಪ್ರಶ್ನೆ ಕೇಳಿ ಅಥವಾ official@flamesone.com ಸಂಪರ್ಕಿಸಿ." },
};
