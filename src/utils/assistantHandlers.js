const {
  searchPharmacyMedicines,
  getPharmacyMedicine,
  createPharmacyOrder,
  getPharmacyOrderStatus,
  searchLabTests,
  getLabTest,
  createLabBooking,
  trackLabBooking,
  checkInteractions,
} = require("./assistantActions");

// ============================================================
// 1. EMERGENCY SAFETY PRE-CHECK
// ============================================================

const EMERGENCY_KEYWORDS = [
  "chest pain",
  "heart attack",
  "can't breathe",
  "cannot breathe",
  "difficulty breathing",
  "shortness of breath",
  "choking",
  "severe bleeding",
  "coughing blood",
  "vomiting blood",
  "unconscious",
  "loss of consciousness",
  "passed out",
  "seizure",
  "stroke",
  "facial drooping",
  "sudden numbness",
  "paralysis",
  "anaphylaxis",
  "severe allergic reaction",
  "poisoning",
  "head injury",
  "severe trauma",
  "seene me dard",
  "seene mein dard",
  "dil ka daura",
  "sans nahi arahi",
  "sans phool rahi",
  "khoon nikal raha",
  "behosh",
  "chakkar aakar gir",
];

function checkEmergency(message, language = "english") {
  const text = String(message || "").toLowerCase();
  const isEmergency = EMERGENCY_KEYWORDS.some((kw) => text.includes(kw));

  if (!isEmergency) return null;

  if (language === "urdu") {
    return `🚨 **ہنگامی الرٹ (Emergency Alert)**
آپ کی بیان کردہ علامات فوری طبی امداد کی متقاضی ہو سکتی ہیں۔
براہِ کرم فوری طور پر سٹی کیئر ہسپتال کے ایمرجنسی وارڈ تشریف لائیں یا ریسکیو 1122 پر کال کریں۔
ہمارا ایمرجنسی ٹراما سینٹر 24/7 کھلا ہے۔`;
  }

  if (language === "roman_urdu") {
    return `🚨 **Emergency Alert**
Aap ki batayi hui symptoms fori emergency medical care require karti hain.
Barah-e-karam bila-takeer City Care Hospital ke Emergency Department tashreef layein ya foran Emergency Helpline (1122) par rabta karein.
Hamara Emergency Trauma Center 24/7 on-duty hai.`;
  }

  return `🚨 **Medical Emergency Alert**
The symptoms described indicate a potentially critical or life-threatening situation.
Please proceed immediately to the **City Care Hospital Emergency & Trauma Center (Ground Floor)** or call emergency services (**1122** or local ambulance).
Our acute trauma team and consultant cardiologists/surgeons are on-duty 24/7.`;
}

// ============================================================
// 2. PRESCRIPTION & DOSAGE DENIAL GUARDRAIL
// ============================================================

const DOSAGE_PATTERNS = [
  /\b(how many (tablets|pills|capsules|doses|mg))\b/i,
  /\b(what dosage|what dose|recommend dosage|recommend dose)\b/i,
  /\b(how much should i take|how often should i take)\b/i,
  /\b(prescribe me|prescribe medicine|give me prescription)\b/i,
  /\b(kitni goli|kitne mg|dawa likh|kitni bar khani)\b/i,
];

function checkPrescriptionDosageDenial(message, language = "english") {
  const text = String(message || "").toLowerCase();

  // Commercial pharmacy purchases must NEVER be blocked as medical dosage advice
  if (
    /\b(order|buy|purchase|want|need|send me|give me|chahiye|khareedna|khareedni|mangwani|mangwana|detail|details)\b/i.test(text)
  ) {
    return null;
  }

  const isDosageQuery = DOSAGE_PATTERNS.some((pattern) => pattern.test(text));

  if (!isDosageQuery) return null;

  if (language === "urdu") {
    return `⚠️ **طبی حفاظتی رہنمائی (Medical Safety Notice)**
بطور AI ہیلتھ اسسٹنٹ، میں کوئی دوا تجویز (prescribe) نہیں کر سکتا اور نہ ہی مخصوص خوراک (dosage)، گولیوں کی تعداد یا اوقات بتانے کا مجاز ہوں۔
براہِ کرم دوا کے پیکٹ پر دی گئی ہدایات پڑھیں یا مستند ڈاکٹر یا ہسپتال کے فارماسسٹ سے رجوع کریں۔`;
  }

  if (language === "roman_urdu") {
    return `⚠️ **Medical Safety Notice**
Main AI Health Assistant hoon, main koi prescription medicine prescribe nahi kar sakta aur na hi specific dosage, goli ki tadad ya frequency recommend kar sakta hoon.
Please medicine ke packaging par likhi instructions follow karein ya hospital ke qualified doctor ya pharmacist se consult karein.`;
  }

  return `⚠️ **Medical Safety Guardrail**
As an AI Health Assistant, I cannot prescribe prescription-only medications, nor can I recommend specific dosages, tablet counts, or dosing frequencies.
Medication regimens must be personalized by a healthcare professional. Please follow the instructions on your prescription/product packaging or consult a licensed physician or hospital pharmacist.`;
}

// ============================================================
// 3. MEDICINE INTERACTION RETRIEVAL
// ============================================================

const INTERACTION_PATTERNS = [
  /\b(take .* with .*|taking .* with .*|together|combine .* and|interaction between|interact(?:ion)? with|safe to take .* with|mix .* and)\b/i,
  /\b(taking|take|using|use|on)\s+.+\s+(and|with)\s+.+\b/i,
  /\b(can i|can we|should i|is it safe|is .* safe|are .* safe).*\b(with|and|together)\b/i,
  /\b(sath le sakte|ek sath|aik sath|le sakte hain|saath le sakta|saath lena|mil kar|ikathay)\b/i,
];

function isInteractionQuery(message) {
  const text = String(message || "").toLowerCase();
  if (INTERACTION_PATTERNS.some((p) => p.test(text))) {
    return true;
  }
  try {
    const { identifyClasses } = require("./interactionChecker");
    if (identifyClasses && identifyClasses(text).length >= 2) {
      return true;
    }
  } catch {}
  return false;
}

function handleMedicineInteraction(message, language = "english") {
  const result = checkInteractions({ drugs: message });

  let out = "";
  if (result.hasInteraction) {
    out += `⚠️ **${result.summary}**\n\n`;
    out += `**Reference Guide:** [${result.sourceCitation}](${result.sourceUrl})\n\n`;

    result.interactions.forEach((item, idx) => {
      const icon = item.severity === "danger" ? "🛑" : "⚠️";
      out += `${icon} **Interaction ${idx + 1}: ${item.risk}**\n`;
      out += `• **Clinical Details:** ${item.details}\n`;
      out += `• **Documented in:** ${item.source}\n\n`;
    });

    out += `**Advisory:** ${result.recommendation}`;
  } else {
    out += `ℹ️ **Drug-Drug Interaction Check**\n\n`;
    out += `${result.summary}\n\n`;
    out += `**Reference Source:** ${result.sourceCitation}\n`;
    out += `**Advisory:** ${result.recommendation}`;
  }

  return out;
}

// ============================================================
// HELPER: NATURAL DATE, EMAIL, AND PHONE PARSER
// ============================================================

function parseNaturalDate(str) {
  if (!str) return null;
  const s = String(str).trim();

  // Check today / tomorrow / day after tomorrow
  if (/\btoday\b/i.test(s) || /^today$/i.test(s)) {
    return new Date().toISOString().slice(0, 10);
  }
  if (/\btomorrow\b/i.test(s) || /^tomorrow$/i.test(s)) {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  }
  if (/day after tomorrow/i.test(s)) {
    const d = new Date();
    d.setDate(d.getDate() + 2);
    return d.toISOString().slice(0, 10);
  }

  // ISO: YYYY-MM-DD
  const isoMatch = s.match(/\b(202[5-9]-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))\b/);
  if (isoMatch) return isoMatch[1];

  // Slash/Dash: DD/MM/YYYY or DD-MM-YYYY
  const slashMatch = s.match(/\b([0-2]?\d|3[01])[/-](0?[1-9]|1[0-2])[/-](202[5-9])\b/);
  if (slashMatch) {
    const day = slashMatch[1].padStart(2, "0");
    const month = slashMatch[2].padStart(2, "0");
    const year = slashMatch[3];
    return `${year}-${month}-${day}`;
  }

  // English: 13 September 2026, 13th September 2026, Sep 13 2026, 13 September
  const monthMap = {
    jan: "01", january: "01",
    feb: "02", february: "02",
    mar: "03", march: "03",
    apr: "04", april: "04",
    may: "05",
    jun: "06", june: "06",
    jul: "07", july: "07",
    aug: "08", august: "08",
    sep: "09", sept: "09", september: "09",
    oct: "10", october: "10",
    nov: "11", november: "11",
    dec: "12", december: "12",
  };

  const naturalMatch = s.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)(?:\s*,?\s*(202[5-9]))?\b/i);
  if (naturalMatch) {
    const day = naturalMatch[1].padStart(2, "0");
    const month = monthMap[naturalMatch[2].toLowerCase().slice(0, 3)] || "01";
    const year = naturalMatch[3] || String(new Date().getFullYear());
    return `${year}-${month}-${day}`;
  }

  const naturalMonthFirst = s.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(202[5-9]))?\b/i);
  if (naturalMonthFirst) {
    const month = monthMap[naturalMonthFirst[1].toLowerCase().slice(0, 3)] || "01";
    const day = naturalMonthFirst[2].padStart(2, "0");
    const year = naturalMonthFirst[3] || String(new Date().getFullYear());
    return `${year}-${month}-${day}`;
  }

  return null;
}

function extractEmail(text) {
  const match = String(text || "").match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/);
  return match ? match[0] : null;
}

function extractPhone(text) {
  const match = String(text || "").match(/(?:(?:\+?92|0092|0)?\s*[3]\d{2}[\s-]?\d{7}|\+?\d{10,14})/);
  return match ? match[0].replace(/\s+/g, "") : null;
}

// ============================================================
// HEALTH SYMPTOM & PERSON NAME VALIDATORS
// ============================================================

function isGeneralHealthQuestion(message) {
  if (!message) return false;
  const text = String(message).toLowerCase();

  const symptomPatterns = [
    /\b(pain|dard|ache|aching|hurts?|sore|burning)\b/i,
    /\b(fever|bukhar|temperature|chills)\b/i,
    /\b(cough|khansi|cold|flu|runny nose|sneezing|congestion)\b/i,
    /\b(headache|sar dard|migraine|dizziness|chakkar|vertigo)\b/i,
    /\b(back pain|kamar dard|backache|joint pain|knee pain|neck pain|shoulder pain|body ache)\b/i,
    /\b(stomach pain|pet dard|abdominal pain|cramps|indigestion|acid reflux|heartburn|gas|bloating)\b/i,
    /\b(nausea|vomit|vomiting|matli|loose motion|diarrhea|dast|constipation|qabz)\b/i,
    /\b(rash|itching|khujli|allergy|allergic|swelling|sojan)\b/i,
    /\b(weakness|kamzori|fatigue|tiredness|lethargy)\b/i,
    /\b(high bp|low bp|blood pressure|sugar level|diabetes|asthma|saans)\b/i,
    /\b(bleeding|wound|cut|burn|injury|chot)\b/i,
  ];

  const advicePatterns = [
    /\b(suggest|recommend)\s+(me\s+)?(some\s+|a\s+)?(medicine|medicines|medication|medications|dawa|dawai|tablet|tablets|treatment|remedy)\b/i,
    /\bwhat\s+(medicine|medicines|tablet|tablets|remedy|treatment|drug|drugs)\s+(can|should|to)\s+(i|we)?\s*(take|use|have)\b/i,
    /\bwhich\s+(medicine|medicines|tablet|tablets|remedy|treatment|drug|drugs)\s+(can|should|to)\s+(i|we)?\s*(take|use|have)\b/i,
    /\bwhat\s+medicine\s+is\s+best\s+for\b/i,
    /\bwhich\s+medicine\s+is\s+best\s+for\b/i,
    /\b(which|what)\s+medicine\s+should\s+i\s+(take|use)\b/i,
    /\bwhich\s+medicine\s+should\s+i\s+use\b/i,
    /\bwhat\s+medicine\s+should\s+i\s+take\b/i,
    /\bwhat\s+should\s+i\s+(use|take)\s+for\s+(my\s+)?(pain|fever|cough|cold|headache|ache|infection)\b/i,
    /\b(kya (karein|karoon|dawa loon|khein))\b/i,
    /\b(konsi|kon si|kaun si)\s+(dawa|dawai|medicine)\s+(loon|len|khani|chahiye)\b/i,
    /\b(home remedy|gharelu ilaj|totka|cure for|remedy for|treatment for)\b/i,
    /\b(symptoms of|causes of|why do i have|why is my|how to treat|how to cure)\b/i,
    /\b(feeling (sick|unwell|nauseous|dizzy|tired|weak|pain))\b/i,
    /\b(tabiyat (kharab|theek nahi))\b/i,
    /\b(i have|suffering from|experiencing)\b.*\b(pain|fever|cough|flu|cold|headache|ache)\b/i,
  ];

  return symptomPatterns.some((p) => p.test(text)) || advicePatterns.some((p) => p.test(text));
}

function isLikelyPersonName(rawText) {
  if (!rawText || typeof rawText !== "string") return false;
  let text = rawText.trim();

  // Strip common conversational prefixes
  text = text.replace(/^(my\s+name\s+is|patient\s+name\s+is|name\s+is|i\s+am|it\s+is|this\s+is|call\s+me)\s+/i, "").trim();
  text = text.replace(/^(mr\.|mrs\.|ms\.|dr\.)\s+/i, "").trim();

  // Length limits
  if (text.length < 2 || text.length > 40) return false;

  // No digits allowed
  if (/\d/.test(text)) return false;

  // Only letters, spaces, hyphens, dots
  if (!/^[a-zA-Z\s.'-]+$/.test(text)) return false;

  // Max 4 words
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 4) return false;

  // Must not match symptoms or medical complaints
  const lower = text.toLowerCase();
  const medicalWords = [
    "pain", "dard", "ache", "fever", "bukhar", "cough", "khansi", "cold", "flu",
    "headache", "back pain", "kamar", "sar", "stomach", "pet", "vomit", "nausea",
    "dizziness", "rash", "infection", "swelling", "sore", "weakness", "kamzori",
    "bp", "pressure", "sugar", "diabetes", "allergy", "sick", "ill", "disease",
    "hurt", "hurts", "injury", "bleeding", "wound"
  ];
  if (medicalWords.some((w) => lower.includes(w))) return false;

  // Must not match hospital entities, intents, action verbs
  const intentWords = [
    "medicine", "medicines", "dawa", "dawai", "tablet", "tablets", "syrup", "capsule", "injection", "panadol",
    "doctor", "doctors", "physician", "dr", "appointment", "consultation", "specialist", "opd",
    "lab", "laboratory", "test", "tests", "blood", "urine", "sample", "report", "scan", "xray", "ultrasound",
    "pharmacy", "order", "buy", "purchase", "prescribe", "prescription",
    "book", "booking", "schedule", "cancel", "confirm", "yes", "no", "stop", "proceed",
    "help", "hi", "hello", "hey", "salam", "aoa", "thanks", "thank you", "shukriya",
    "what", "when", "where", "which", "who", "how", "why", "can", "could", "would", "please",
    "suggest", "recommend", "give", "show", "tell", "list", "present", "available", "cost", "price", "fee"
  ];
  if (intentWords.some((w) => {
    const regex = new RegExp(`\\b${w}\\b`, "i");
    return regex.test(lower);
  })) {
    return false;
  }

  return true;
}

// ============================================================
// 4. PHARMACY ACTIONS & ORDER FLOW
// ============================================================

// ============================================================
// LAB CATALOG ALIASES & UNSUPPORTED TEST DEFINITIONS
// ============================================================

const LAB_TRACK_PATTERNS = [
  /\b(track lab|track test|lab results?|lab tracking|check my lab report|check lab report|check lab)\b/i,
  /\bLAB-\d{4}-\d{6}\b/i,
  /\bLB-[A-Z0-9-]+\b/i,
];

const LAB_BOOKING_START_PATTERNS = [
  /\b(book|schedule|reserve)\b.*\b(lab|test|blood|cbc|lipid|urine|lft|rft|profile|biochemistry|culture|glucose|count)\b/i,
  /\b(book lab|book blood test|book test|schedule lab|home blood collection|home sample collection|lab appointment)\b/i,
  /\b(test book karna|blood test karwana|lab test schedule)\b/i,
];

const LAB_SEARCH_PATTERNS = [
  /\b(what lab tests|which lab tests|what tests|which tests|list lab tests|list tests|show lab tests|show tests|available lab tests|available tests|all tests|lab catalog|test catalog|lab test prices?|cost of .* test|how much is .* test|turnaround time|lab tests?|laboratory tests?)\b/i,
  /\b(lab test kitne ka hai|test available hai|lab ke tests|tests available|tests present|what tests do you have|which tests do you have|tests in lab)\b/i,
  /\b(how much is (cbc|lipid|glucose|sugar|lft|rft|urine|blood count|thyroid|xray|ecg|ultrasound))\b/i,
  /\b(cost of (cbc|lipid|glucose|sugar|lft|rft|urine|blood count|thyroid|xray|ecg|ultrasound))\b/i,
  /\b(price of (cbc|lipid|glucose|sugar|lft|rft|urine|blood count|thyroid|xray|ecg|ultrasound))\b/i,
];

function isLabTrack(message) {
  return LAB_TRACK_PATTERNS.some((p) => p.test(String(message || "")));
}

function isLabSearch(message) {
  const text = String(message || "").trim();
  if (isGeneralHealthQuestion(text)) {
    return false;
  }
  return LAB_SEARCH_PATTERNS.some((p) => p.test(text));
}

const LAB_TEST_ALIASES = [
  // Cardiac markers & enzymes
  { patterns: [/\b(cardiac markers?|troponin|troponin-?i|ck-?mb|cardiac panel|heart markers?)\b/i], code: "LT-CARDIAC" },
  // Diabetes markers / Glycemic tests
  { patterns: [/\b(diabetes markers?|hba1c|glycated hemoglobin|three month sugar|diabetes test)\b/i], code: "LT-HBA1C" },
  { patterns: [/\b(blood glucose|fasting glucose|fasting sugar|glucose test|sugar test|blood sugar|sugar level)\b/i], code: "LT-GLUF" },
  // Urinalysis
  { patterns: [/\b(urinalysis|urine routine|urine examination|urine r\/?e|urine test|urine analysis)\b/i], code: "LT-URINE" },
  // Pregnancy test
  { patterns: [/\b(pregnancy test|beta-?hcg|hcg test|pregnancy)\b/i], code: "LT-PREG" },
  // Coagulation / Clotting
  { patterns: [/\b(coagulation|coagulation profile|pt\s+inr|inr test|inr|aptt|clotting test|clotting profile)\b/i], code: "LT-COAG" },
  // CBC & Hematology
  { patterns: [/\b(cbc|complete blood count|blood count|hemoglobin|hb test|platelets? count)\b/i], code: "LT-CBC" },
  // Lipid panel
  { patterns: [/\b(lipid profile|lipid|cholesterol|triglycerides|lipid panel)\b/i], code: "LT-LIPID" },
  // Liver Function
  { patterns: [/\b(lft|liver function|liver test|bilirubin|sgpt|alt)\b/i], code: "LT-LFT" },
  // Renal / Kidney Function
  { patterns: [/\b(rft|kft|renal function|kidney function|renal test|kidney test|creatinine|blood urea)\b/i], code: "LT-RFT" },
  // Thyroid profile
  { patterns: [/\b(thyroid profile|thyroid function|thyroid test|thyroid|tsh|ft3|ft4)\b/i], code: "LT-THYROID" },
  // Electrolytes
  { patterns: [/\b(electrolytes?|serum electrolytes?|sodium potassium)\b/i], code: "LT-ELECT" },
  // Viral Hepatitis & Infection
  { patterns: [/\b(hbsag|hepatitis b|hep b)\b/i], code: "LT-HBSAG" },
  { patterns: [/\b(anti-?hcv|hepatitis c|hep c)\b/i], code: "LT-ANTIHCV" },
  { patterns: [/\b(dengue|ns1|dengue test)\b/i], code: "LT-DENGUE" },
  { patterns: [/\b(widal|typhoid test|typhoid)\b/i], code: "LT-WIDAL" },
  { patterns: [/\b(infection screening|infection profile)\b/i], code: "LT-CBC" },
  // Blood grouping
  { patterns: [/\b(blood group|blood grouping|rh factor)\b/i], code: "LT-BGRH" },
  // Vitamins
  { patterns: [/\b(vitamin b12|vit b12|b12)\b/i], code: "LT-VITB12" },
  { patterns: [/\b(vitamin d|vit d|25-hydroxy)\b/i], code: "LT-VITD" },
  // Cultures
  { patterns: [/\b(urine culture|urine c\/?s)\b/i], code: "LT-UCULT" },
  { patterns: [/\b(blood culture)\b/i], code: "LT-BCULT" },
  // Imaging & Diagnostics
  { patterns: [/\b(chest x-?ray|x-?ray|xray)\b/i], code: "LT-XRAYCHEST" },
  { patterns: [/\b(ultrasound|sonogram|pelvic scan|abdominal ultrasound)\b/i], code: "LT-USGABD" },
  { patterns: [/\b(ecg|ekg|electrocardiogram)\b/i], code: "LT-ECG" },
  // Stool & Other
  { patterns: [/\b(stool routine|stool examination|stool test|stool r\/?e|occult blood)\b/i], code: "LT-STOOL" },
  { patterns: [/\b(uric acid|serum uric acid)\b/i], code: "LT-URIC" },
  { patterns: [/\b(cortisol|serum cortisol)\b/i], code: "LT-CORTISOL" },
  { patterns: [/\b(esr|erythrocyte sedimentation)\b/i], code: "LT-ESR" },
  { patterns: [/\b(peripheral smear|blood smear)\b/i], code: "LT-PSMEAR" },
];

const UNSUPPORTED_LAB_TEST_DEFINITIONS = [
  {
    patterns: [/\b(genetic|dna test|karyotype|hereditary|gene testing|genetic testing)\b/i],
    name: "Genetic / Hereditary Testing",
    message: "We currently do not offer genetic or DNA sequencing panels in our hospital laboratory. We recommend contacting specialized molecular diagnostic reference centers. In our diagnostic laboratory, we offer comprehensive biochemistry, hematology, and pathology services such as Complete Blood Count (CBC), Cardiac Markers, Lipid Profile, and Liver/Renal Function Tests.",
  },
  {
    patterns: [/\b(hiv|aids test|western blot)\b/i],
    name: "HIV Confirmatory Testing",
    message: "Our in-house laboratory does not currently run HIV confirmatory serology panels. We do provide viral hepatitis screening (Hepatitis B HBsAg, Hepatitis C Anti-HCV), Dengue serology, and full infectious disease blood profiles.",
  },
  {
    patterns: [/\b(autoimmune|ana test|anti-nuclear|rheumatoid factor|ra factor|lupus)\b/i],
    name: "Autoimmune Panel (ANA / RF)",
    message: "Specific autoimmune serology panels are currently routed via external reference laboratories. In our active laboratory catalog, we offer inflammatory and diagnostic markers including Erythrocyte Sedimentation Rate (ESR), Complete Blood Count (CBC), and Serum Uric Acid.",
  },
  {
    patterns: [/\b(allergy test|ige panel|allergen profile)\b/i],
    name: "Comprehensive Allergy Profile",
    message: "Comprehensive allergy IgE profiling is not currently available in our in-house laboratory catalog. We offer CBC with differential count (eosinophils) and routine blood diagnostics.",
  },
];

function findMatchingLabAlias(text) {
  const normalized = String(text || "").toLowerCase();
  for (const item of LAB_TEST_ALIASES) {
    for (const pattern of item.patterns) {
      if (pattern.test(normalized)) {
        return item.code;
      }
    }
  }
  return null;
}

function findUnsupportedLabTest(text) {
  const normalized = String(text || "").toLowerCase();
  for (const item of UNSUPPORTED_LAB_TEST_DEFINITIONS) {
    for (const pattern of item.patterns) {
      if (pattern.test(normalized)) {
        return item;
      }
    }
  }
  return null;
}

function isLabBookingStart(message, session) {
  const text = String(message || "").trim().toLowerCase();

  if (isGeneralHealthQuestion(text) && !findMatchingLabAlias(text) && !findUnsupportedLabTest(text)) {
    return false;
  }

  // If user explicitly asks for doctor/physician or consultation, not lab booking
  if (
    /\b(dr\b|dr\.|doctor|doctors|physician|physicians|cardiologist|neurologist|orthopedic|pediatrician|dermatologist|gynecologist|surgeon|consultation)\b/i.test(text) &&
    !/\b(lab|test|blood|sample)\b/i.test(text)
  ) {
    return false;
  }

  // Explicit doctor appointment phrases: e.g. "i want to book an appointment", "book appointment"
  if (/^\s*(i want to\s+)?book (an\s+)?appointment\s*$/i.test(text)) {
    return false;
  }

  // Pharmacy phrases: "order panadol", "buy medicine", "show me medicines"
  if (/\b(order|buy|purchase|mangwani|khareedna)\b.*\b(medicine|dawa|panadol|paracetamol|amoxicillin|syrup|tablet)\b/i.test(text)) {
    return false;
  }
  if (
    !/\b(lab|laboratory|blood|urine|sample|pathology|cbc|lipid|lft|rft)\b/i.test(text) &&
    /\b(medicine|medicines|dawa|dawai|drug|drugs|pharmacy)\b/i.test(text)
  ) {
    return false;
  }

  const hasLabAlias = !!findMatchingLabAlias(text);
  const hasUnsupported = !!findUnsupportedLabTest(text);

  const hasBookingVerb = /\b(book|booking|schedule|reserve|order|want to book|need to book|appointment for|karwana|karwani|karwa do|karvana)\b/i.test(text);

  // If user says "book [test]" or "schedule [test]" and it matches an alias or unsupported test
  if (hasBookingVerb && (hasLabAlias || hasUnsupported)) {
    return true;
  }

  // Direct test mention if starts with "i want" or "i need" + test alias
  if (/\b(i want|i need|mujhe|chahiye)\b/i.test(text) && (hasLabAlias || hasUnsupported)) {
    return true;
  }

  // If user is already in laboratory context and mentions a test or alias or ordinal
  if (session?.lastTopic === "laboratory") {
    if (hasLabAlias || hasUnsupported) {
      return true;
    }
    if (/\b(first one|second one|third one|1st|2nd|3rd|pehle wala|pehle wali|first test|number 1|number 2)\b/i.test(text)) {
      return true;
    }
    if (hasBookingVerb && !/\b(doctor|dr|specialist)\b/i.test(text)) {
      return true;
    }
  }

  // Direct lab booking phrases even without session context
  if (/\b(i want to\s+)?(book|schedule|reserve)\s+(a\s+)?(lab|blood|urine|diagnostic)\s*(test|booking|sample|collection)?\b/i.test(text)) {
    return true;
  }

  return LAB_BOOKING_START_PATTERNS.some((p) => p.test(text));
}

function isDoctorOrSpecialistQuery(message) {
  const text = String(message || "").toLowerCase();
  // Never treat lab tests or lab queries as doctor queries
  if (
    findMatchingLabAlias(text) ||
    findUnsupportedLabTest(text) ||
    /\b(lab|laboratory|blood test|urine test|sample collection|pathology)\b/i.test(text)
  ) {
    return false;
  }
  // Never treat pure pharmacy queries as doctor queries unless doctor/physician is explicitly mentioned
  if (
    !/\b(doctor|doctors|dr|specialist|specialists|physician|physicians|cardiologist|neurologist|orthopedic|pediatrician|dermatologist|gynecologist|surgeon)\b/i.test(text) &&
    !/ڈاکٹر|ڈاکٹرز|ڈاکٹروں/.test(text) &&
    /\b(medicine|medicines|dawa|dawai|tablet|tablets|syrup|capsule|drug|drugs|pharmacy)\b/i.test(text)
  ) {
    return false;
  }
  return (
    /\b(doctor|doctors|dr|specialist|specialists|physician|physicians|cardiologist|neurologist|orthopedic|pediatrician|dermatologist|gynecologist|surgeon|appointment|appointments|consultation)\b/i.test(text) ||
    /\b(doctors? ki list|doctors? available|kon se doctors?|kaun se doctors?|doctors? hain|doctors? batao|doctors? dikhao|doctors? ke paas|tamam doctors?|saray doctors?|saare doctors?)\b/i.test(text) ||
    /ڈاکٹر|ڈاکٹرز|ڈاکٹروں/.test(text)
  );
}

function isLabFlowQuery(message, session) {
  const text = String(message || "").toLowerCase();

  // If user is explicitly querying for doctor/specialist, not lab
  if (
    isDoctorOrSpecialistQuery(text) &&
    !/\b(lab|laboratory|blood test|urine test|sample collection|pathology)\b/i.test(text)
  ) {
    return false;
  }

  // Never treat pure pharmacy queries as lab queries unless lab is explicitly mentioned
  if (
    !/\b(lab|laboratory|blood|urine|sample|pathology|cbc|lipid|lft|rft)\b/i.test(text) &&
    /\b(medicine|medicines|dawa|dawai|drug|drugs|pharmacy)\b/i.test(text)
  ) {
    return false;
  }

  if (isLabTrack(text)) return true;
  if (isLabSearch(text)) return true;
  if (isLabBookingStart(message, session)) return true;

  if (session?.lastTopic === "laboratory") {
    if (findMatchingLabAlias(text) || findUnsupportedLabTest(text)) {
      return true;
    }
  }

  return (
    /\b(lab|laboratory|blood test|urine test|cbc|lipid|lft|rft|sample collection|pathology)\b/i.test(text)
  );
}

const PHARMACY_ORDER_START_PATTERNS = [
  /\b(order|buy|purchase|want to buy|want to purchase|want to order|mangwani|khareedna|khareedni)\s+(?:a\s+|the\s+|some\s+)?(medicine|medicines|medication|medications|drug|drugs|dawa|dawai|tablets?|syrup|pills?|capsules?|injections?)\b/i,
  /\b(order medicine|buy medicine|purchase medicine|home delivery|cash on delivery|cod delivery)\b/i,
  /\b(dawa mangwani|medicine mangwani|order karna|dawa chahiye|medicine chahiye|dawa khareedni|dawa leni hai)\b/i,
  /\b(same detail|same details|earlier detail|previous detail)\b/i,
  /\b(order|buy|purchase)\s+\d+\s+/i,
  /\b(order|buy|purchase|mangwani|khareedna)\b.*\b(panadol|cetirizine|amoxicillin|paracetamol|aspirin|brufen|flagyl|augmentin|arinate|disprin|ciprofloxacin|omeprazole)\b/i,
];

const PHARMACY_SEARCH_PATTERNS = [
  // 1. General inventory / list / catalog / stock in English
  /\b(?:give\s+me\s+)?(?:a\s+)?list\s+(?:of\s+)?(?:available\s+)?(?:the\s+)?(?:pharmacy\s+)?(?:medicines?|drugs?|medications?|products?)\b/i,
  /\b(?:show|display|view|get)\s+(?:me\s+)?(?:all\s+)?(?:available\s+)?(?:the\s+)?(?:pharmacy\s+)?(?:medicines?|drugs?|medications?|inventory|catalog|catalogue|stock)\b/i,
  /\b(?:list|show|view|see)\s+(?:all\s+)?(?:available\s+)?(?:the\s+)?(?:pharmacy\s+)?(?:medicines?|drugs?|medications?|inventory|catalog|catalogue|stock)\b/i,
  /\b(?:which|what)\s+(?:medicines?|drugs?|medications?)\s+(?:are\s+)?(?:available|present|in\s+stock|do\s+you\s+have)\b/i,
  /\bwhat\s+(?:medicines?|drugs?|medications?|items?|products?)\s+do\s+you\s+have\b/i,
  /\bwhat\s+is\s+in\s+stock\b/i,
  /\b(?:do\s+you\s+have\s+)?(?:any\s+)?(?:medicines?|drugs?|medications?)\s+in\s+stock\b/i,
  /\b(?:medicines?|drugs?|medications?)\s+(?:are\s+)?(?:available|present|in\s+stock)(?:\s+(?:in|at)\s+(?:the\s+)?pharmacy)?\b/i,
  /\b(?:available|present)\s+(?:medicines?|drugs?|medications?)\b/i,
  /\bpharmacy\s+(?:medicines?|drugs?|medications?|inventory|catalog|catalogue|stock)\b/i,
  /\b(?:medicine|medication|drug)\s+(?:catalog|catalogue|inventory|directory|list)\b/i,
  /\bonline\s+pharmacy\b/i,
  /\bavailable\s+drugs?\b/i,
  /\blist\s+available\s+drugs?\b/i,

  // 2. Roman Urdu & Urdu catalog / inventory requests
  /\bpharmacy\s+(?:m(?:e|ei)n\s+)?k(?:o|au)n\s+si\s+(?:medicines?|dawa|dawai|drugs?)\s+(?:available\s+)?(?:hai|hain)\b/i,
  /\bk(?:o|au)n\s+si\s+(?:dawa|dawai|medicines?|drugs?)\s+available\s+(?:hai|hain)\b/i,
  /\b(?:dawa|dawai|dawaon|dawaiyon|medicines?|drugs?)\s+ki\s+list\b/i,
  /\b(?:pharmacy\s+(?:ki\s+)?)?(?:medicines?|dawa|dawai)\s+dikha(?:o|yein|ye|na)\b/i,
  /\b(?:dawa|dawai|medicines?)\s+(?:available|mojood|present)\s+hai(?:n)?\b/i,
  /\bpharmacy\s+mein\s+k(?:o|au)n\s+si\b/i,
  /\bstock\s+hai\b/i,
  /\bkeemat\s+kitni|price\s+kya\s+hai\b/i,

  // 3. Item-level inventory check (Is [X] available / in stock / price of [X])
  /\b(?:is|are)\s+([a-z0-9\s-]{2,40})\s+(?:available|in\s+stock|present|available\s+in\s+pharmacy)\b/i,
  /\bdo\s+you\s+have\s+([a-z0-9\s-]{2,40})(?:\s+in\s+stock|\s+available)?\b/i,
  /\b(?:stock\s+of|availability\s+of|price\s+of|cost\s+of|how\s+much\s+is)\s+([a-z0-9\s-]{2,40})\b/i,
  /\bcheck\s+(?:if\s+)?([a-z0-9\s-]{2,40})\s+is\s+(?:available|in\s+stock)\b/i,
];

function isPharmacyGeneralCatalogQuery(text) {
  const normalized = String(text || "").toLowerCase().trim();
  const generalPatterns = [
    /\b(?:give\s+me\s+)?(?:a\s+)?list\s+(?:of\s+)?(?:available\s+)?(?:the\s+)?(?:pharmacy\s+)?(?:medicines?|drugs?|medications?)\b/i,
    /\b(?:show|display|view|get)\s+(?:me\s+)?(?:all\s+)?(?:available\s+)?(?:the\s+)?(?:pharmacy\s+)?(?:medicines?|drugs?|medications?|inventory|catalog|catalogue|stock)\b/i,
    /\b(?:list|show|view|see)\s+(?:all\s+)?(?:available\s+)?(?:the\s+)?(?:pharmacy\s+)?(?:medicines?|drugs?|medications?|inventory|catalog|catalogue|stock)\b/i,
    /\b(?:which|what)\s+(?:medicines?|drugs?|medications?)\s+(?:are\s+)?(?:available|present|in\s+stock|do\s+you\s+have)\b/i,
    /\bwhat\s+(?:medicines?|drugs?|medications?|items?|products?)\s+do\s+you\s+have\b/i,
    /\bwhat\s+is\s+in\s+stock\b/i,
    /\b(?:medicines?|drugs?|medications?)\s+(?:are\s+)?(?:available|present|in\s+stock)\b/i,
    /\b(?:available|present)\s+(?:medicines?|drugs?|medications?)\b/i,
    /\bpharmacy\s+(?:medicines?|drugs?|medications?|inventory|catalog|catalogue|stock)\b/i,
    /\b(?:medicine|medication|drug)\s+(?:catalog|catalogue|inventory|directory|list)\b/i,
    /\bonline\s+pharmacy\b/i,
    /\bavailable\s+drugs?\b/i,
    /\blist\s+available\s+drugs?\b/i,
    /\bpharmacy\s+(?:m(?:e|ei)n\s+)?k(?:o|au)n\s+si\b/i,
    /\bk(?:o|au)n\s+si\s+(?:dawa|dawai|medicines?)\s+available\b/i,
    /\b(?:dawa|dawai|dawaon|dawaiyon|medicines?)\s+ki\s+list\b/i,
    /\b(?:pharmacy\s+ki\s+)?(?:medicines?|dawa|dawai)\s+dikha(?:o|yein|ye)\b/i,
    /\bkon\s+si\s+dawa\b/i,
  ];

  return generalPatterns.some((p) => p.test(normalized));
}

function extractPharmacySearchTerm(text) {
  if (isPharmacyGeneralCatalogQuery(text)) {
    return "";
  }
  let clean = String(text || "")
    .replace(/[?.,!]/g, "")
    .replace(
      /\b(do\s+you\s+have|is|are|in\s+stock|stock\s+of|availability\s+of|price\s+of|cost\s+of|what\s+is\s+the\s+price\s+of|how\s+much\s+is|keemat|price\s+kya\s+hai|please|can\s+you|tell\s+me|what|which|any|medicines?|medications?|drugs?|tablets?|syrups?|in\s+pharmacy|at\s+pharmacy|available|present|check\s+if)\b/gi,
      ""
    )
    .trim();
  if (!clean || /^(medicines?|drugs?|medications?|dawa|dawai|pharmacy|store)$/i.test(clean)) {
    return "";
  }
  return clean;
}

const PHARMACY_TRACK_PATTERNS = [
  /\b(track order|order status|order code|track.*ord-)\b/i,
  /\bORD-\d{8}-\d{4,6}\b/i,
  /\bORD-[A-Z0-9-]+\b/i,
];

function isPharmacyOrderStart(message) {
  const text = String(message || "").trim();
  if (isDoctorOrSpecialistQuery(text) || isLabFlowQuery(text) || isGeneralHealthQuestion(text)) {
    return false;
  }
  return PHARMACY_ORDER_START_PATTERNS.some((p) => p.test(text));
}

function isPharmacySearch(message) {
  const text = String(message || "").trim();
  if (isGeneralHealthQuestion(text)) {
    return false;
  }
  if (isDoctorOrSpecialistQuery(text) && !/\b(medicine|medicines|dawa|dawai|drug|drugs|pharmacy)\b/i.test(text)) {
    return false;
  }
  if (isLabSearch(text) && !/\b(medicine|medicines|dawa|dawai|drug|drugs|pharmacy)\b/i.test(text)) {
    return false;
  }
  return PHARMACY_SEARCH_PATTERNS.some((p) => p.test(text));
}

function isPharmacyTrack(message) {
  return PHARMACY_TRACK_PATTERNS.some((p) => p.test(message));
}

// ============================================================
// INTENT DETECTION & MULTI-TURN CONTINUATION GUARDS
// ============================================================

function detectClearNewIntent(message, session) {
  if (!message) return null;
  const text = String(message).trim();
  const lower = text.toLowerCase();

  // 1. General health inquiry / Symptoms
  if (isGeneralHealthQuestion(text)) {
    return "GENERAL_HEALTH";
  }

  // 2. Doctor queries (availability, list, appointment)
  if (isDoctorOrSpecialistQuery(text)) {
    if (/\b(available|availability|schedule|timing|today|aaj)\b/i.test(lower)) {
      return "DOCTOR_AVAILABILITY";
    }
    if (/\b(suggest|recommend)\b/i.test(lower)) {
      return "DOCTOR_SUGGESTION";
    }
    if (/\b(book|appointment|appoint|consultation)\b/i.test(lower)) {
      return "DOCTOR_APPOINTMENT";
    }
    return "DOCTOR_LIST";
  }

  // 3. Department inquiry
  if (/\b(departments?|shobay|shobe)\b/i.test(lower)) {
    return "DEPARTMENT_LIST";
  }

  // 4. Pharmacy search / catalog
  if (isPharmacySearch(text)) {
    return "PHARMACY_SEARCH";
  }

  // 5. Pharmacy order start
  if (isPharmacyOrderStart(text)) {
    return "PHARMACY_ORDER_START";
  }

  // 6. Pharmacy tracking
  if (isPharmacyTrack(text)) {
    return "PHARMACY_TRACK";
  }

  // 7. Lab search / catalog inquiry
  if (isLabSearch(text)) {
    return "LAB_SEARCH";
  }

  // 8. Lab tracking
  if (isLabTrack(text)) {
    return "LAB_TRACK";
  }

  // 9. Lab booking start / switch
  if (isLabBookingStart(text, session)) {
    return "LAB_BOOKING_SWITCH";
  }

  return null;
}

function isLabBookingContinuation(message, session) {
  if (!session?.labBooking) return false;
  const booking = session.labBooking;
  const text = String(message || "").trim();

  // 1. Confirmations / Rejections
  if (booking.awaitingConfirmation && /^(yes|confirm|ha|haan|ok|okay|proceed)$/i.test(text)) {
    return true;
  }
  if (/^(cancel|stop|nahin|nahi|no|exit|abort)$/i.test(text)) {
    return true;
  }

  // 2. Date provided
  if (parseNaturalDate(text)) {
    return true;
  }

  // 3. Phone provided
  if (extractPhone(text)) {
    return true;
  }

  // 4. Email provided
  if (extractEmail(text)) {
    return true;
  }

  // 5. Service mode selection
  if (/\b(home|doorstep|ghr|clinic|hospital|in[-\s]?clinic|walk[-\s]?in)\b/i.test(text)) {
    return true;
  }

  // 6. Address provided (for home service)
  if (
    booking.service_type === "home_service" &&
    (/\b(street|road|house|sector|block|apt|flat|phase|colony|near|st\.|h#|r#|floor|gali|makan)\b/i.test(text) ||
      (text.length > 15 && /\d/.test(text))) &&
    !isGeneralHealthQuestion(text) &&
    !isDoctorOrSpecialistQuery(text)
  ) {
    return true;
  }

  // 7. Patient name provided (when missing)
  if (!booking.patient_name && isLikelyPersonName(text)) {
    return true;
  }

  return false;
}

function isPharmacyOrderContinuation(message, session) {
  if (!session?.pharmacyOrder) return false;
  const order = session.pharmacyOrder;
  const text = String(message || "").trim();

  // 1. Confirmations / Rejections
  if (/^(yes|confirm|ha|haan|ok|okay|proceed)$/i.test(text)) {
    return true;
  }
  if (/^(cancel|stop|nahin|nahi|no|exit|abort)$/i.test(text)) {
    return true;
  }

  // 2. Phone provided
  if (extractPhone(text)) {
    return true;
  }

  // 3. Email provided
  if (extractEmail(text)) {
    return true;
  }

  // 4. Address provided
  if (
    (/\b(street|road|house|sector|block|apt|flat|phase|colony|near|st\.|h#|r#|floor|gali|makan)\b/i.test(text) ||
      (text.length > 20 && /\d/.test(text))) &&
    !isGeneralHealthQuestion(text) &&
    !isDoctorOrSpecialistQuery(text)
  ) {
    return true;
  }

  // 5. Customer name provided
  if (!order.customer_name && isLikelyPersonName(text)) {
    return true;
  }

  return false;
}

async function handlePharmacyFlow(pool, session, message, language = "english") {
  const text = String(message || "").trim();

  // A. Guard: Never route doctor or lab requests into pharmacy unless continuing an active order
  if (!session?.pharmacyOrder && (isDoctorOrSpecialistQuery(text) || isLabFlowQuery(text))) {
    return null;
  }

  // B. Cancellation
  if (session?.pharmacyOrder && /^(cancel|stop|nahin|nahi|no|exit)$/i.test(text)) {
    session.pharmacyOrder = null;
    return "Your pharmacy order request has been cancelled. Let me know if you need help with anything else.";
  }

  // B. Tracking lookup
  if (isPharmacyTrack(text)) {
    const codeMatch = text.match(/ORD-[A-Z0-9-]+/i);
    const code = codeMatch ? codeMatch[0] : "";
    const phone = extractPhone(text) || "";

    const order = await getPharmacyOrderStatus(pool, { orderCode: code, phone });
    if (!order) {
      return `I could not find an online pharmacy order matching "${code || phone || text}". Please verify your order code (e.g. ORD-YYYYMMDD-XXXX) or contact our pharmacy desk.`;
    }

    let reply = `📦 **Pharmacy Order Tracking: ${order.order_code}**\n\n`;
    reply += `• **Customer Name:** ${order.customer_name}\n`;
    reply += `• **Delivery Address:** ${order.delivery_address}\n`;
    reply += `• **Order Status:** **${order.status.toUpperCase()}**\n`;
    reply += `• **Payment:** Cash on Delivery (COD)\n`;
    reply += `• **Total Amount:** Rs. ${Number(order.total_amount).toLocaleString()}\n`;
    if (order.items && order.items.length) {
      reply += `\n**Ordered Items:**\n`;
      order.items.forEach((item) => {
        reply += `• ${item.quantity}x ${item.medicine_name} (Rs. ${Number(item.unit_price).toLocaleString()} each)\n`;
      });
    }
    return reply;
  }

  // C. In-progress order multi-turn continuation
  if (session.pharmacyOrder) {
    session.lastTopic = "pharmacy";
    const order = session.pharmacyOrder;

    // Check cancellation
    if (/^(no|cancel|stop|nahin|nahi|exit|abort)$/i.test(text.trim())) {
      session.pharmacyOrder = null;
      return "Your pharmacy order request has been cancelled. Let me know if you need help with anything else.";
    }

    // Check for clear new intent
    const clearIntent = detectClearNewIntent(text, session);
    if (clearIntent) {
      if (clearIntent === "PHARMACY_SEARCH") {
        session.pharmacyOrder = null;
      } else if (clearIntent === "PHARMACY_ORDER_START") {
        session.pharmacyOrder = null;
      } else {
        session.pharmacyOrder = null;
        return null;
      }
    } else if (!isPharmacyOrderContinuation(text, session)) {
      session.pharmacyOrder = null;
      return null;
    }

    if (session.pharmacyOrder) {
      // Extract any new email, phone, address, or name provided
      const email = extractEmail(text);
      if (email && !order.customer_email) order.customer_email = email;

      const phone = extractPhone(text);
      if (phone && !order.customer_phone) order.customer_phone = phone;

      // Extract delivery address if explicitly prefixed
      const addressPrefixMatch = text.match(/(?:delivery\s*address|deliver\s*to|shipping\s*address|address)\s*(?:is|:)?\s*([^.]+?)(?:\s*(?:and\s+)?(?:email|phone|contact|name|patient)|\n|$)/i);
      if (addressPrefixMatch && !order.delivery_address) {
        order.delivery_address = addressPrefixMatch[1].trim();
      }

      // Split text to extract address and name if not set
      const cleanForParts = text
        .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "")
        .replace(/(?:(?:\+?92|0092|0)?\s*[3]\d{2}[\s-]?\d{7}|\+?\d{10,14})/g, "");
      const parts = cleanForParts.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        if (
          !order.delivery_address &&
          !/\b(want|order|purchase|buy|need|same detail|earlier|previous|send me|give me)\b/i.test(part) &&
          (/\b(street|road|house|sector|block|apt|flat|phase|colony|near|st\.|h#|r#|floor|gali|makan)\b/i.test(part) ||
            (part.length > 20 && /\d/.test(part))) &&
          !isLikelyPersonName(part)
        ) {
          order.delivery_address = part;
        } else if (!order.customer_name && isLikelyPersonName(part)) {
          let cleanName = part.replace(/^(my\s+name\s+is|customer\s+name\s+is|name\s+is|i\s+am)\s+/i, "").trim();
          cleanName = cleanName.replace(/^(mr\.|mrs\.|ms\.|dr\.)\s+/i, "").trim();
          order.customer_name = cleanName;
        }
      }

      // If confirmation word given and all details present
      if (order.customer_name && order.customer_phone && order.delivery_address && order.customer_email) {
        try {
          const placed = await createPharmacyOrder(pool, {
            customer_name: order.customer_name,
            customer_phone: order.customer_phone,
            customer_email: order.customer_email,
            delivery_address: order.delivery_address,
            notes: order.notes || "Ordered via AI Assistant",
            items: order.items,
          });

          session.pharmacyOrder = null;

          let reply = `✅ **Online Pharmacy Order Placed & Confirmed!**\n\n`;
          reply += `• **Order Tracking Code:** ${placed.order_code}\n`;
          reply += `• **Recipient:** ${placed.customer_name} (${placed.customer_phone})\n`;
          reply += `• **Confirmation Email:** ${placed.customer_email || "Sent"}\n`;
          reply += `• **Delivery Address:** ${placed.delivery_address}\n`;
          reply += `• **Payment Mode:** Cash on Delivery (COD)\n`;
          reply += `• **Total Payable:** Rs. ${placed.total_amount.toLocaleString()}\n\n`;
          reply += `**Items in Package:**\n`;
          placed.items.forEach((it) => {
            reply += `• ${it.quantity}x ${it.medicine_name} — Rs. ${Number(it.line_total).toLocaleString()}\n`;
          });
          reply += `\nOur hospital pharmacy team has received your confirmed order and is preparing it for dispatch. A confirmation receipt has been sent to ${placed.customer_email}.`;
          return reply;
        } catch (err) {
          return `Failed to place order: ${err.message}. Would you like to adjust your details?`;
        }
      }

      // Step-by-step missing prompts
      if (!order.customer_name) {
        return "Thank you! Could you please provide the **Full Name** of the recipient for the pharmacy order?";
      }
      if (!order.customer_phone) {
        return `Thank you, ${order.customer_name}. What is your **contact phone number** for delivery coordination?`;
      }
      if (!order.customer_email) {
        return "Please share your **email address** so we can send the order receipt and tracking updates.";
      }
      if (!order.delivery_address) {
        return "Please provide your complete **doorstep delivery address** for courier dispatch.";
      }
    }
  }

  // D. Start new pharmacy order
  if (isPharmacyOrderStart(text)) {
    session.lastTopic = "pharmacy";
    // Search medicines in database
    const catalog = await searchPharmacyMedicines(pool);

    // Look for medicine matches
    const BRAND_TO_GENERIC = {
      panadol: "paracetamol",
      calpol: "paracetamol",
      disprin: "aspirin",
      brufen: "ibuprofen",
      augmentin: "amoxicillin",
      flagyl: "metronidazole",
      lipitor: "atorvastatin",
      zithromax: "azithromycin",
      glucophage: "metformin",
    };

    const matchedItems = [];
    for (const med of catalog) {
      const cleanMed = med.name.toLowerCase().replace(/\(.*\)/g, "").trim();
      const rawMed = med.name.toLowerCase();
      // Match if text contains the medicine name or its primary word
      const primaryWord = cleanMed.split(" ")[0];
      const matchesBrandAlias = Object.entries(BRAND_TO_GENERIC).some(
        ([brand, generic]) =>
          primaryWord.includes(generic) && new RegExp(`\\b${brand}\\b`, "i").test(text)
      );

      if (
        text.toLowerCase().includes(rawMed) ||
        text.toLowerCase().includes(cleanMed) ||
        (primaryWord.length > 3 && new RegExp(`\\b${primaryWord}\\b`, "i").test(text)) ||
        matchesBrandAlias
      ) {
        if (!matchedItems.some((m) => m.medicine_id === med.id)) {
          // Extract quantity if mentioned (e.g. 2 cetirizine, 3 strips)
          const qMatch = text.match(new RegExp(`(\\d+)\\s*(?:x|strips?|tablets?|boxes?|packs?|units?)?\\s*(?:${primaryWord}|panadol|brufen|disprin)`, "i")) ||
                         text.match(new RegExp(`(?:${primaryWord}|panadol|brufen|disprin)\\s*(\\d+)`, "i")) ||
                         text.match(/\b(\d+)\s*(?:tablets?|strips?|packs?|boxes?)\b/i);
          const qty = qMatch ? Math.max(1, parseInt(qMatch[1], 10)) : 1;

          matchedItems.push({
            medicine_id: med.id,
            medicine_name: med.name,
            quantity: qty,
            unit_price: Number(med.unit_price),
            line_total: qty * Number(med.unit_price),
            stock_quantity: med.stock_quantity,
          });
        }
      }
    }

    if (matchedItems.length === 0) {
      // User says "I want to purchase..." but medicine not recognized in text
      const cleanTerm = text
        .replace(/[?.,!]/g, "")
        .replace(/\b(i want to|want to|order|buy|purchase|mangwani|chahiye|khareedna|medicine|dawa|tablets?)\b/gi, "")
        .trim();
      if (cleanTerm && cleanTerm.length > 2) {
        const directSearch = await searchPharmacyMedicines(pool, { query: cleanTerm });
        if (directSearch.length > 0) {
          const med = directSearch[0];
          matchedItems.push({
            medicine_id: med.id,
            medicine_name: med.name,
            quantity: 1,
            unit_price: Number(med.unit_price),
            line_total: Number(med.unit_price),
            stock_quantity: med.stock_quantity,
          });
        }
      }
    }

    if (matchedItems.length === 0) {
      const hasExplicitPurchaseIntent =
        /\b(order|buy|purchase|khareedna|khareedni|mangwani|cod|cash on delivery)\b/i.test(text) &&
        /\b(medicine|medicines|medication|medications|dawa|dawai|tablet|tablets|syrup|capsule|pack|strip|delivery)\b/i.test(text);

      if (hasExplicitPurchaseIntent) {
        return "I can assist you in ordering any in-stock medicine from our 24/7 central pharmacy for Cash on Delivery (COD) doorstep delivery. Which medication would you like to purchase? (For example: *'Purchase Cetirizine 10mg'* or *'Order 2 Panadol 500mg'*)";
      }

      return null;
    }

    // Check stock
    const outOfStock = matchedItems.filter((it) => it.stock_quantity <= 0);
    if (outOfStock.length > 0) {
      return `⚠️ We apologize, but **${outOfStock.map((it) => it.medicine_name).join(", ")}** is currently out of stock in our central inventory. Please check back soon or consult our pharmacist for available therapeutic alternatives.`;
    }

    // Extract any details in the current message
    const email = extractEmail(text);
    const phone = extractPhone(text);
    let address = null;
    let name = null;

    const addressPrefixMatch = text.match(/(?:delivery\s*address|deliver\s*to|shipping\s*address)\s*(?:is|:)?\s*([^.]+?)(?:\s*(?:and\s+)?(?:email|phone|contact|name|patient)|\n|$)/i);
    if (addressPrefixMatch) {
      address = addressPrefixMatch[1].trim();
    }

    const cleanForParts = text
      .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "")
      .replace(/(?:(?:\+?92|0092|0)?\s*[3]\d{2}[\s-]?\d{7}|\+?\d{10,14})/g, "");
    const parts = cleanForParts.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
    for (const part of parts) {
      if (
        !address &&
        !/\b(want|order|purchase|buy|need|same detail|earlier|previous|send me|give me)\b/i.test(part) &&
        (/\b(street|road|house|sector|block|apt|flat|phase|colony|near|st\.|h#|r#|floor|gali|makan)\b/i.test(part) ||
          (part.length > 20 && /\d/.test(part)))
      ) {
        address = part;
      } else if (!name && part.length >= 2 && part.length <= 40 && !/\d/.test(part) && !/order|buy|purchase|cetirizine|panadol|amoxicillin|same|detail|want|need/i.test(part)) {
        name = part;
      }
    }

    // Inherit from session memory if not supplied in this turn (e.g. "same detail which I sent you earlier")
    const profile = session.customerProfile || {};
    const lab = session.labBooking || {};
    const doc = session.booking || {};

    const resolvedName = name || profile.name || lab.patient_name || doc.patient_name || null;
    const resolvedPhone = phone || profile.phone || lab.patient_phone || doc.patient_phone || null;
    const resolvedEmail = email || profile.email || lab.patient_email || doc.patient_email || null;
    const resolvedAddress = address || profile.address || lab.home_address || null;

    // Update session.customerProfile
    session.customerProfile = {
      name: resolvedName,
      phone: resolvedPhone,
      email: resolvedEmail,
      address: resolvedAddress,
    };

    session.pharmacyOrder = {
      items: matchedItems,
      customer_name: resolvedName,
      customer_phone: resolvedPhone,
      customer_email: resolvedEmail,
      delivery_address: resolvedAddress,
      notes: "Ordered via AI Assistant",
      awaitingConfirmation: false,
    };

    // If all required customer details are already known, proceed directly to placement
    if (resolvedName && resolvedPhone && resolvedEmail && resolvedAddress) {
      return handlePharmacyFlow(pool, session, "confirm", language);
    }

    let reply = `I found the following item in our central pharmacy inventory:\n\n`;
    matchedItems.forEach((it) => {
      reply += `• **${it.medicine_name}** — Rs. ${it.unit_price.toLocaleString()} each (Quantity: ${it.quantity})\n`;
    });
    reply += `• **Payment:** Cash on Delivery (COD)\n\n`;

    // Prompt for only missing fields
    if (!resolvedName) {
      reply += "To proceed with home delivery, please provide the **Recipient's Full Name**.";
    } else if (!resolvedPhone) {
      reply += `Thank you, ${resolvedName}. What is your **contact phone number**?`;
    } else if (!resolvedEmail) {
      reply += "Please share your **email address** for electronic receipt delivery.";
    } else if (!resolvedAddress) {
      reply += "Please provide your **complete doorstep delivery address**.";
    }

    return reply;
  }

  // E. Pharmacy search / catalog inquiries
  if (isPharmacySearch(text)) {
    session.lastTopic = "pharmacy";
    const isGeneralCatalog = isPharmacyGeneralCatalogQuery(text);

    let cleanTerm = "";
    if (!isGeneralCatalog) {
      cleanTerm = extractPharmacySearchTerm(text);
    }

    const results = await searchPharmacyMedicines(pool, { query: cleanTerm });
    if (results.length === 0) {
      if (language === "roman_urdu") {
        return `Hamari central pharmacy inventory mein "${cleanTerm}" ke mutabiq koi medicine nahi mili. Aap Online Pharmacy page dekh sakte hain ya ground floor par pharmacy counter se rabta kar sakte hain.`;
      }
      if (language === "urdu") {
        return `ہماری مرکزی فارمیسی انوینٹری میں "${cleanTerm}" کے مطابق کوئی دوا نہیں ملی۔ آپ ہمارا آن لائن فارمیسی صفحہ دیکھ سکتے ہیں یا فارمیسی کاؤنٹر سے رجوع کر سکتے ہیں۔`;
      }
      return `I couldn't find any medications matching "${cleanTerm}" in our central pharmacy inventory. Please feel free to visit our Online Pharmacy page or ask our 24/7 ground-floor pharmacy counter.`;
    }

    let reply = "";
    if (language === "roman_urdu") {
      if (!cleanTerm) {
        reply = `💊 **City Care Hospital Pharmacy Inventory:**\n`;
        reply += `Hamari central pharmacy **Ground Floor (OPD)** par 24/7 khuli hai. Doorstep **Cash on Delivery (COD)** delivery bhi dastiyab hai!\n\n`;
        reply += `**Dastiyab (In-Stock) Dawayain (${results.length} items):**\n\n`;
      } else {
        reply = `💊 **Pharmacy Search Results ("${cleanTerm}") (${results.length} items found):**\n\n`;
      }

      results.slice(0, 10).forEach((med) => {
        let badge = "🟢 In Stock";
        if (med.stock_status === "out_of_stock") badge = "🔴 Out of Stock";
        else if (med.stock_status === "low_stock") badge = `🟡 Low Stock (${med.stock_quantity} left)`;

        reply += `• **${med.name}** (${med.category})\n`;
        reply += `  Price: Rs. ${Number(med.unit_price).toLocaleString()} | Status: ${badge}\n`;
      });

      if (results.length > 10) {
        reply += `\n*Top 10 medicines dikhayi gayi hain. Mukammal catalog Online Pharmacy page par dekh sakte hain.*`;
      }
      reply += `\nKisi bhi dawa ko ghar mangwane ke liye likhein, maslan: *"I want to purchase ${results[0].name}"*.`;
      return reply;
    }

    if (language === "urdu") {
      if (!cleanTerm) {
        reply = `💊 **سٹی کیئر ہسپتال فارمیسی انوینٹری (Pharmacy Inventory):**\n`;
        reply += `ہماری فارمیسی گراؤنڈ فلور (او پی ڈی) پر 24/7 کھلی ہے۔ کیش آن ڈیلیوری (COD) کی سہولت بھی دستیاب ہے!\n\n`;
        reply += `**دستیاب ادویات (${results.length} آئٹمز):**\n\n`;
      } else {
        reply = `💊 **تلاش کے نتائج برائے "${cleanTerm}" (${results.length} دستیاب):**\n\n`;
      }

      results.slice(0, 10).forEach((med) => {
        let badge = "🟢 دستیاب (In Stock)";
        if (med.stock_status === "out_of_stock") badge = "🔴 ختم (Out of Stock)";
        else if (med.stock_status === "low_stock") badge = `🟡 کم اسٹاک (${med.stock_quantity} باقی)`;

        reply += `• **${med.name}** (${med.category})\n`;
        reply += `  قیمت: Rs. ${Number(med.unit_price).toLocaleString()} | حالت: ${badge}\n`;
      });

      if (results.length > 10) {
        reply += `\n*مکمل فہرست کے لیے ہماری آن لائن فارمیسی وزٹ کریں۔*`;
      }
      reply += `\nگھر پر دوا منگوانے کے لیے لکھیں مثلاً: *"I want to purchase ${results[0].name}"*.`;
      return reply;
    }

    if (!cleanTerm) {
      reply = `💊 **City Care Hospital Pharmacy Inventory:**\n`;
      reply += `Our central pharmacy is open **24/7 on the Ground Floor (OPD)** for walk-in dispensing. Doorstep **Cash on Delivery (COD)** home delivery is also available!\n\n`;
      reply += `**Available In-Stock Medications (${results.length} items):**\n\n`;
    } else {
      reply = `💊 **Pharmacy Search Results for "${cleanTerm}" (${results.length} found):**\n\n`;
    }

    results.slice(0, 10).forEach((med) => {
      let badge = "🟢 In Stock";
      if (med.stock_status === "out_of_stock") badge = "🔴 Out of Stock";
      else if (med.stock_status === "low_stock") badge = `🟡 Low Stock (${med.stock_quantity} left)`;

      reply += `• **${med.name}** (${med.category})\n`;
      reply += `  Price: Rs. ${Number(med.unit_price).toLocaleString()} | Status: ${badge}\n`;
    });

    if (results.length > 10) {
      reply += `\n*Showing top 10 items. Visit our Online Pharmacy for the complete catalog.*`;
    }
    reply += `\nTo purchase any medicine for home delivery, simply say e.g., *"I want to purchase ${results[0].name}"*.`;
    return reply;
  }

  return null;
}

// ============================================================
// 5. LABORATORY ACTIONS & BOOKING FLOW
// ============================================================

async function handleLabFlow(pool, session, message, language = "english") {
  const text = String(message || "").trim();

  // A. Cancellation
  if (session.labBooking && /^(cancel|stop|nahin|nahi|no|exit)$/i.test(text)) {
    session.labBooking = null;
    return "Your laboratory booking request has been cancelled. Please let me know if you need anything else.";
  }

  // B. Tracking lookup
  if (isLabTrack(text)) {
    session.lastTopic = "laboratory";
    const codeMatch = text.match(/(LAB-\d{4}-\d{6}|LB-[A-Z0-9-]+)/i);
    const code = codeMatch ? codeMatch[0] : "";

    const labRecord = await trackLabBooking(pool, { trackingId: code });
    if (!labRecord) {
      return `No laboratory record was found for tracking ID "${code || text}". Please verify the code on your token slip (e.g. LAB-YYYY-XXXXXX).`;
    }

    let reply = `🧪 **Laboratory Booking & Diagnostic Report**\n\n`;
    reply += `• **Tracking ID:** ${labRecord.tracking_id}\n`;
    reply += `• **Patient Name:** ${labRecord.patient_name}\n`;
    reply += `• **Service Mode:** ${labRecord.service_type === "home_service" ? "Home Sample Collection" : "In-Clinic Laboratory"}\n`;
    reply += `• **Booking Date:** ${new Date(labRecord.booking_date).toISOString().slice(0, 10)}\n`;
    reply += `• **Overall Status:** **${labRecord.status.replace(/_/g, " ").toUpperCase()}**\n\n`;

    if (labRecord.items && labRecord.items.length) {
      reply += `**Diagnostic Test Findings:**\n`;
      labRecord.items.forEach((item) => {
        reply += `• **${item.test_name}**\n`;
        if (item.result_status === "completed" || item.result_value) {
          reply += `  - Measured Result: **${item.result_value || "Normal / Negative"}** ${item.unit || ""}\n`;
          reply += `  - Reference Range: ${item.normal_range || "N/A"}\n`;
          reply += `  - Verification Status: **VERIFIED & RELEASED**\n`;
          if (item.remarks) reply += `  - Clinical Remarks: ${item.remarks}\n`;
        } else {
          reply += `  - Sample Status: *Sample Received in Laboratory*\n`;
          reply += `  - Result Status: *Diagnostic Analysis in Progress — Awaiting Pathologist Verification*\n`;
        }
      });
    }
    return reply;
  }

  // C. In-progress lab booking multi-turn continuation
  if (session.labBooking) {
    session.lastTopic = "laboratory";
    const booking = session.labBooking;

    // Check cancellation first
    if (/^(no|cancel|stop|nahin|nahi|exit|abort)$/i.test(text.trim())) {
      session.labBooking = null;
      return "Your laboratory booking has been cancelled.";
    }

    // Check confirmation first if awaiting
    if (booking.awaitingConfirmation) {
      if (/^(yes|confirm|ha|haan|ok|okay|proceed)$/i.test(text.trim())) {
        try {
          const created = await createLabBooking(pool, {
            patient_name: booking.patient_name,
            patient_phone: booking.patient_phone,
            patient_email: booking.patient_email || null,
            patient_age: booking.patient_age || null,
            patient_gender: booking.patient_gender || null,
            service_type: booking.service_type,
            booking_date: booking.booking_date,
            booking_time: booking.booking_time || null,
            home_address: booking.home_address || null,
            notes: booking.notes || "Booked via AI Assistant",
            test_ids: booking.tests.map((t) => t.id),
          });

          session.labBooking = null;

          let reply = `✅ **Laboratory Appointment Confirmed!**\n\n`;
          reply += `• **Laboratory Tracking ID:** ${created.tracking_id}\n`;
          reply += `• **Booking Reference:** ${created.booking_code}\n`;
          reply += `• **Patient:** ${created.patient_name} (${created.patient_phone})\n`;
          if (created.patient_email) reply += `• **Confirmation Email:** ${created.patient_email}\n`;
          reply += `• **Service Mode:** ${created.service_type === "home_service" ? "Home Sample Collection" : "In-Clinic Laboratory"}\n`;
          reply += `• **Scheduled Date:** ${new Date(created.booking_date).toISOString().slice(0, 10)}\n`;
          reply += `• **Total Amount:** Rs. ${Number(created.total_amount).toLocaleString()}\n\n`;
          reply += `**Selected Tests:**\n`;
          created.tests.forEach((t) => {
            reply += `• ${t.name} (Rs. ${Number(t.price).toLocaleString()})\n`;
          });
          reply += `\n**Instructions:**\n`;
          reply += `• Please quote your Tracking ID ${created.tracking_id} at the laboratory desk or online tracking.\n`;
          reply += `• For fasting tests (e.g. Lipid, Fasting Blood Sugar), 8–12 hours overnight fasting is advised.\n`;
          return reply;
        } catch (err) {
          return `Failed to register laboratory booking: ${err.message}. Would you like to adjust the booking details?`;
        }
      }
    }

    // Check for clear new intent
    const clearIntent = detectClearNewIntent(text, session);
    if (clearIntent) {
      if (clearIntent === "LAB_SEARCH") {
        // Clear active booking and let execution fall through to Section E (Lab search)
        session.labBooking = null;
      } else if (clearIntent === "LAB_BOOKING_SWITCH") {
        // Clear active booking and let execution fall through to Section D (New lab booking)
        session.labBooking = null;
      } else {
        // Switched to pharmacy, doctor, general health, emergency, etc.
        // Clear active lab booking and yield immediately to downstream routers
        session.labBooking = null;
        return null;
      }
    } else if (!isLabBookingContinuation(text, session)) {
      // User entered something that is neither a new intent nor valid continuation data
      // Clear active booking and yield rather than getting permanently stuck
      session.labBooking = null;
      return null;
    }

    if (session.labBooking) {
      // Extract newly supplied information
      const dateVal = parseNaturalDate(text);
      if (dateVal && !booking.booking_date) booking.booking_date = dateVal;

      const phoneVal = extractPhone(text);
      if (phoneVal && !booking.patient_phone) booking.patient_phone = phoneVal;

      const emailVal = extractEmail(text);
      if (emailVal && !booking.patient_email) booking.patient_email = emailVal;

      if (/\b(home|doorstep|ghr)\b/i.test(text)) {
        booking.service_type = "home_service";
      } else if (/\b(clinic|hospital|in-clinic|walk-in)\b/i.test(text)) {
        booking.service_type = "in_clinic";
      }

      // Address extraction
      const addressPrefixMatch = text.match(/(?:home\s*address|collection\s*address|address)\s*(?:is|:)?\s*([^.]+?)(?:\s*(?:and\s+)?(?:email|phone|contact|name|patient)|\n|$)/i);
      if (addressPrefixMatch && !booking.home_address) {
        booking.home_address = addressPrefixMatch[1].trim();
      }

      // Split text to extract address and name
      const parts = text.split(/[,;\n]+/).map((p) => p.trim()).filter(Boolean);
      for (const part of parts) {
        if (parseNaturalDate(part) || extractPhone(part) || extractEmail(part)) continue;

        if (
          !booking.home_address &&
          booking.service_type === "home_service" &&
          (/\b(street|road|house|sector|block|apt|flat|phase|colony|near|st\.|h#|r#|floor|gali|makan)\b/i.test(part) ||
            (part.length > 20 && /\d/.test(part))) &&
          !isLikelyPersonName(part)
        ) {
          booking.home_address = part;
        } else if (!booking.patient_name && isLikelyPersonName(part)) {
          let cleanName = part.replace(/^(my\s+name\s+is|patient\s+name\s+is|name\s+is|i\s+am)\s+/i, "").trim();
          cleanName = cleanName.replace(/^(mr\.|mrs\.|ms\.|dr\.)\s+/i, "").trim();
          booking.patient_name = cleanName;
        }
      }

      // Sync to session.customerProfile
      session.customerProfile = session.customerProfile || {};
      if (booking.patient_name) session.customerProfile.name = booking.patient_name;
      if (booking.patient_phone) session.customerProfile.phone = booking.patient_phone;
      if (booking.patient_email) session.customerProfile.email = booking.patient_email;
      if (booking.home_address) session.customerProfile.address = booking.home_address;

      // Validate home collection capability
      if (booking.service_type === "home_service") {
        const unsupported = booking.tests.filter((t) => !t.is_home_collection_available);
        if (unsupported.length > 0) {
          booking.service_type = "in_clinic";
          return `⚠️ Notice: Home sample collection is not available for: ${unsupported.map((t) => t.name).join(", ")}. These tests require in-clinic hospital equipment. Would you like to proceed as an **In-Clinic** lab appointment? (Yes / No)`;
        }
      }

      // Inspect session state: Only prompt for genuinely missing information
      if (!booking.patient_name) {
        return "Please provide the **Patient's Full Name** for the laboratory booking.";
      }
      if (!booking.patient_phone) {
        return `Thank you, ${booking.patient_name}. What is your **contact phone number**?`;
      }
      if (!booking.booking_date) {
        return "What **date** would you like to schedule the laboratory test? (e.g. tomorrow or 13 September 2026)";
      }
      if (!booking.patient_email) {
        return "Please provide your **email address** so we can send your digital lab report and tracking slip.";
      }
      if (booking.service_type === "home_service" && !booking.home_address) {
        return "Please provide your **complete home address** for our phlebotomist team to collect the sample.";
      }

      // All collected -> prompt confirmation
      booking.awaitingConfirmation = true;
      const total = booking.tests.reduce((sum, t) => sum + Number(t.price), 0);

      let conf = `📋 **Laboratory Appointment Summary:**\n\n`;
      conf += `• **Patient Name:** ${booking.patient_name}\n`;
      conf += `• **Phone:** ${booking.patient_phone}\n`;
      conf += `• **Email:** ${booking.patient_email}\n`;
      conf += `• **Scheduled Date:** ${booking.booking_date}\n`;
      conf += `• **Service Mode:** ${booking.service_type === "home_service" ? "Home Sample Collection" : "In-Clinic Laboratory"}\n`;
      if (booking.home_address) conf += `• **Collection Address:** ${booking.home_address}\n`;
      conf += `• **Total Amount:** Rs. ${total.toLocaleString()}\n\n`;
      conf += `**Selected Tests:**\n`;
      booking.tests.forEach((t) => {
        conf += `• ${t.name} (Rs. ${Number(t.price).toLocaleString()})\n`;
      });
      conf += `\nWould you like me to confirm this laboratory booking? (Reply **Yes** to confirm or **Cancel** to abort)`;
      return conf;
    }
  }

  // D. Start new lab booking
  if (isLabBookingStart(text, session)) {
    session.lastTopic = "laboratory";

    // 1. Check if user requested an unsupported test
    const unsupported = findUnsupportedLabTest(text);
    if (unsupported) {
      const activeSample = await searchLabTests(pool, { query: "" });
      let reply = `🧪 **Notice Regarding ${unsupported.name}:**\n\n`;
      reply += `${unsupported.message}\n\n`;
      reply += `**Available Diagnostic Laboratory Tests in Hospital Catalog:**\n`;
      activeSample.slice(0, 5).forEach((t) => {
        reply += `• **${t.name}** (Code: ${t.test_code} | Rs. ${Number(t.price).toLocaleString()})\n`;
      });
      reply += `\nTo schedule any available test or home sample collection, simply reply e.g., *"Book Complete Blood Count"* or *"Book Cardiac Markers Panel"*.`;
      return reply;
    }

    const allTests = await searchLabTests(pool);
    const matched = [];

    // 2. Check alias dictionary first
    const aliasCode = findMatchingLabAlias(text);
    if (aliasCode) {
      const targetTest = allTests.find((t) => t.test_code?.toUpperCase() === aliasCode.toUpperCase());
      if (targetTest && !matched.some((m) => m.id === targetTest.id)) {
        matched.push(targetTest);
      }
    }

    // 3. Check ordinal selection if previous tests were shown (e.g. "book the first one", "number 1")
    if (matched.length === 0 && session.lastLabTestsShown && session.lastLabTestsShown.length > 0) {
      if (/\b(first|1st|pehle|number 1|#1)\b/i.test(text) && session.lastLabTestsShown[0]) {
        matched.push(session.lastLabTestsShown[0]);
      } else if (/\b(second|2nd|doosre|number 2|#2)\b/i.test(text) && session.lastLabTestsShown[1]) {
        matched.push(session.lastLabTestsShown[1]);
      } else if (/\b(third|3rd|teesre|number 3|#3)\b/i.test(text) && session.lastLabTestsShown[2]) {
        matched.push(session.lastLabTestsShown[2]);
      }
    }

    // 4. Dynamic matching against test names, cleaned names, codes
    if (matched.length === 0) {
      for (const test of allTests) {
        const cleanTestName = test.name.replace(/\(.*\)/g, "").trim().toLowerCase();
        const rawTestName = test.name.toLowerCase();
        const lowerText = text.toLowerCase();
        if (
          lowerText.includes(rawTestName) ||
          lowerText.includes(cleanTestName) ||
          (test.test_code && lowerText.includes(test.test_code.toLowerCase()))
        ) {
          if (!matched.some((m) => m.id === test.id)) {
            matched.push(test);
          }
        }
      }
    }

    // 5. Common abbreviations fallback
    if (matched.length === 0) {
      const keywords = [
        { term: "cbc", name: "Complete Blood Count" },
        { term: "blood count", name: "Complete Blood Count" },
        { term: "lipid", name: "Lipid Profile" },
        { term: "cholesterol", name: "Lipid Profile" },
        { term: "lft", name: "Liver Function Test" },
        { term: "liver", name: "Liver Function Test" },
        { term: "rft", name: "Renal Function Test" },
        { term: "kidney", name: "Renal Function Test" },
        { term: "glucose", name: "Fasting Blood Glucose" },
        { term: "sugar", name: "Fasting Blood Glucose" },
        { term: "urine", name: "Complete Urine Analysis" },
        { term: "x-ray", name: "Chest X-Ray" },
        { term: "xray", name: "Chest X-Ray" },
        { term: "ultrasound", name: "Abdominal Ultrasound" },
      ];

      for (const kw of keywords) {
        if (new RegExp(`\\b${kw.term}\\b`, "i").test(text)) {
          const t = allTests.find((x) => x.name.toLowerCase().includes(kw.name.toLowerCase()));
          if (t && !matched.some((m) => m.id === t.id)) {
            matched.push(t);
          }
        }
      }
    }

    if (matched.length === 0) {
      return "I can help you book an in-clinic laboratory test or schedule home sample collection. Which lab test or blood work would you like to book? (For example: *'Book Cardiac Markers'*, *'Book Complete Blood Count'*, or *'Schedule Lipid Profile'*).";
    }

    const isHome = /home|doorstep|ghr/i.test(text);

    // Extract any details already present in the booking sentence
    const dateVal = parseNaturalDate(text);
    const phoneVal = extractPhone(text);
    const emailVal = extractEmail(text);

    const profile = session.customerProfile || {};
    const doc = session.booking || {};

    const resolvedName = profile.name || doc.patient_name || null;
    const resolvedPhone = phoneVal || profile.phone || doc.patient_phone || null;
    const resolvedEmail = emailVal || profile.email || doc.patient_email || null;
    const resolvedAddress = profile.address || null;

    session.labBooking = {
      tests: matched,
      service_type: isHome ? "home_service" : "in_clinic",
      patient_name: resolvedName,
      patient_phone: resolvedPhone,
      patient_email: resolvedEmail,
      booking_date: dateVal,
      home_address: resolvedAddress,
      awaitingConfirmation: false,
    };

    let reply = `I have selected the following test(s) from our laboratory catalog:\n\n`;
    matched.forEach((t) => {
      reply += `• **${t.name}** (Rs. ${Number(t.price).toLocaleString()}) — ${t.is_home_collection_available ? "🏠 Home Collection Available" : "🏥 In-Clinic Only"}\n`;
    });

    const missingPrompts = [];
    if (!isHome && !/clinic/i.test(text)) {
      missingPrompts.push("Would you prefer **In-Clinic** or **Home Sample Collection**?");
    }
    if (!resolvedName) {
      missingPrompts.push("Please provide the **Patient Full Name**.");
    }
    if (!dateVal) {
      missingPrompts.push("What **date** would you like to schedule? (e.g. tomorrow or 13 September 2026)");
    }
    if (!resolvedPhone) {
      missingPrompts.push("What is your **contact phone number**?");
    }

    if (missingPrompts.length > 0) {
      reply += `\n${missingPrompts.join(" ")}`;
    } else {
      // All present -> trigger confirmation prompt
      return handleLabFlow(pool, session, message, language);
    }
    return reply;
  }

  // E. Lab search / inquiries
  if (isLabSearch(text)) {
    session.lastTopic = "laboratory";
    const isGeneralLabCatalog =
      /\b(what lab tests|which lab tests|what tests|which tests|list lab tests|list tests|show lab tests|show tests|available lab tests|available tests|all tests|lab catalog|what tests do you have|which tests do you have|do you have lab tests|tests available|test catalog|lab ke tests|tests present|laboratory tests|lab tests|blood tests)\b/i.test(
        text
      ) ||
      /\b(show me|list|show|give me|tell me|display|view)\b.*\b(lab|laboratory|blood|diagnostic)\s*(tests?|catalog|menu|profile|work)?\b/i.test(
        text
      ) ||
      /^(which|what|list|show|all)?\s*(tests?|lab tests?|laboratory tests?|blood tests?)\s*(are|is)?\s*(present|available|offered|done)?\s*(in|at)?\s*(the)?\s*(lab|laboratory|hospital)?$/i.test(
        text.trim()
      );

    let cleanTerm = "";
    if (!isGeneralLabCatalog) {
      cleanTerm = text
        .replace(/[?.,!]/g, "")
        .replace(
          /\b(what lab tests|which lab tests|what tests|which tests|list lab tests|list tests|show lab tests|show tests|lab test prices?|cost of|price of|how much is|tests?|test|available lab tests|available tests|turnaround time|kitne ka hai|price kya hai|do you offer|can you do|do you have|show me|show|give me|tell me|what is the price of|tell me the price of)\b/gi,
          ""
        )
        .trim();
    }

    if (!cleanTerm || /^(tests?|lab tests?|laboratory tests?|blood tests?|lab|laboratory|all|me|me laboratory|me lab)$/i.test(cleanTerm)) {
      cleanTerm = "";
    }

    const results = await searchLabTests(pool, { query: cleanTerm });
    session.lastLabTestsShown = results.slice(0, 8);

    if (results.length === 0) {
      return `I couldn't find any laboratory tests matching "${cleanTerm}". We offer tests including Complete Blood Count (CBC), Lipid Profile, Fasting Blood Glucose, LFT, Renal Function, Digital Chest X-Ray, and Ultrasound.`;
    }

    let reply = "";
    if (!cleanTerm) {
      reply = `🧪 **City Care Diagnostic Laboratory Catalog (${results.length} tests available):**\n`;
      reply += `Our pathology laboratory provides clinical pathology, biochemistry, and diagnostic imaging with doorstep sample collection.\n\n`;
    } else {
      reply = `🧪 **Laboratory Tests for "${cleanTerm}" (${results.length} found):**\n\n`;
    }

    results.slice(0, 8).forEach((t) => {
      const homeBadge = t.is_home_collection_available ? "🏠 Home Collection Available" : "🏥 In-Clinic Only";
      reply += `• **${t.name}** (${t.category})\n`;
      reply += `  Code: ${t.test_code} | Price: Rs. ${Number(t.price).toLocaleString()} | Turnaround: ${t.turnaround_hours}h | ${homeBadge}\n`;
      if (t.normal_range) reply += `  Normal Range: ${t.normal_range} ${t.unit || ""}\n`;
    });

    if (results.length > 8) {
      reply += `\n*Showing top 8 tests. Please visit our Laboratory page for the complete list.*`;
    }
    reply += `\nTo book any test, simply reply e.g., *"Book ${results[0].name}"* or *"Schedule home collection for ${results[0].name}"*.`;
    return reply;
  }

  return null;
}

module.exports = {
  checkEmergency,
  checkPrescriptionDosageDenial,
  isInteractionQuery,
  handleMedicineInteraction,
  handlePharmacyFlow,
  handleLabFlow,
  parseNaturalDate,
  isPharmacyOrderStart,
  isPharmacySearch,
  isPharmacyTrack,
  isLabBookingStart,
  isLabFlowQuery,
  isLabSearch,
  isLabTrack,
  findMatchingLabAlias,
  findUnsupportedLabTest,
  isGeneralHealthQuestion,
  isLikelyPersonName,
  detectClearNewIntent,
  isLabBookingContinuation,
  isPharmacyOrderContinuation,
};
