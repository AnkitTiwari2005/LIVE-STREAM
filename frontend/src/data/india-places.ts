/**
 * Offline birth-place data for the Kundli cascading selector: 28 states + 8 union territories.
 *
 * Each `places` list holds district headquarters, major cities and well-known pilgrimage towns, written as the
 * common English name a geocoder resolves as "<Place>, <State>, India". Lists are curated by hand (not generated
 * from an official gazetteer); anyone born elsewhere uses the "Other city / town" option and types the name.
 */

export type IndiaRegion = {
  code: string;
  kind: 'state' | 'ut';
  nameEn: string;
  nameHi: string;
  places: string[];
};

/** Sentinel values for the two <select> elements. */
export const STATE_OUTSIDE_INDIA = '__OTHER_OUTSIDE_INDIA__';
export const PLACE_OTHER_IN_STATE = '__OTHER_TOWN_IN_STATE__';

const list = (names: string): string[] =>
  Array.from(new Set(names.split('|').map((s) => s.trim()).filter(Boolean))).sort((a, b) =>
    a.localeCompare(b, 'en'),
  );

const region = (code: string, kind: 'state' | 'ut', nameEn: string, nameHi: string, names: string): IndiaRegion => ({
  code,
  kind,
  nameEn,
  nameHi,
  places: list(names),
});

export const INDIA_REGIONS: IndiaRegion[] = [
  region('AP', 'state', 'Andhra Pradesh', 'आंध्र प्रदेश',
    'Adoni|Amalapuram|Amaravati|Anakapalli|Anantapur|Bapatla|Bhimavaram|Chilakaluripet|Chirala|Chittoor|Dharmavaram|Eluru|Gudivada|Guntakal|Guntur|Hindupur|Kadapa|Kakinada|Kavali|Kurnool|Machilipatnam|Madanapalle|Mangalagiri|Markapur|Nandyal|Narasaraopet|Narsapuram|Nellore|Ongole|Palakollu|Parvathipuram|Proddatur|Puttaparthi|Rajahmundry|Rayachoti|Srikakulam|Srikalahasti|Tadepalligudem|Tadipatri|Tenali|Tirumala|Tirupati|Vijayawada|Visakhapatnam|Vizianagaram'),
  region('AR', 'state', 'Arunachal Pradesh', 'अरुणाचल प्रदेश',
    'Aalo|Along|Anini|Bomdila|Changlang|Daporijo|Itanagar|Khonsa|Naharlagun|Pasighat|Roing|Seppa|Tawang|Tezu|Yingkiong|Ziro'),
  region('AS', 'state', 'Assam', 'असम',
    'Barpeta|Biswanath Chariali|Bongaigaon|Dhekiajuli|Dhemaji|Dhubri|Dibrugarh|Dispur|Diphu|Goalpara|Golaghat|Guwahati|Haflong|Hailakandi|Hojai|Jorhat|Karimganj|Kokrajhar|Mangaldoi|Majuli|Morigaon|Nagaon|Nalbari|North Lakhimpur|Sivasagar|Silchar|Tezpur|Tinsukia'),
  region('BR', 'state', 'Bihar', 'बिहार',
    'Araria|Arrah|Aurangabad|Banka|Barh|Begusarai|Bettiah|Bhabua|Bhagalpur|Bihar Sharif|Bodh Gaya|Buxar|Chhapra|Danapur|Darbhanga|Dehri|Forbesganj|Gaya|Gopalganj|Hajipur|Jamalpur|Jamui|Jehanabad|Katihar|Khagaria|Kishanganj|Lakhisarai|Madhepura|Madhubani|Mokama|Motihari|Munger|Muzaffarpur|Nalanda|Nawada|Patna|Purnia|Raxaul|Saharsa|Samastipur|Sasaram|Sheikhpura|Sheohar|Sitamarhi|Siwan|Sonepur|Supaul'),
  region('CG', 'state', 'Chhattisgarh', 'छत्तीसगढ़',
    'Ambikapur|Balod|Baloda Bazar|Bemetara|Bhilai|Bijapur|Bilaspur|Champa|Dalli Rajhara|Dantewada|Dhamtari|Durg|Gariaband|Jagdalpur|Janjgir|Jashpur|Kanker|Kawardha|Kondagaon|Korba|Mahasamund|Mungeli|Narayanpur|Naya Raipur|Pendra|Raigarh|Raipur|Rajnandgaon|Sukma|Surajpur'),
  region('GA', 'state', 'Goa', 'गोवा',
    'Bicholim|Canacona|Cuncolim|Curchorem|Margao|Mapusa|Mormugao|Old Goa|Panaji|Pernem|Ponda|Quepem|Sanguem|Sanquelim|Valpoi|Vasco da Gama'),
  region('GJ', 'state', 'Gujarat', 'गुजरात',
    'Ahmedabad|Amreli|Anand|Ankleshwar|Bardoli|Bharuch|Bhavnagar|Bhuj|Bilimora|Botad|Deesa|Dahod|Dwarka|Gandhidham|Gandhinagar|Godhra|Gondal|Himmatnagar|Idar|Jamnagar|Jetpur|Junagadh|Kalol|Kheda|Lunavada|Mandvi|Mehsana|Modasa|Morbi|Mundra|Nadiad|Navsari|Palanpur|Palitana|Patan|Porbandar|Rajkot|Siddhpur|Somnath|Surat|Surendranagar|Unjha|Vadodara|Valsad|Vapi|Veraval|Vyara|Wadhwan'),
  region('HR', 'state', 'Haryana', 'हरियाणा',
    'Ambala|Bahadurgarh|Ballabgarh|Bhiwani|Charkhi Dadri|Dabwali|Faridabad|Fatehabad|Gurugram|Hansi|Hisar|Jhajjar|Jind|Kaithal|Karnal|Kurukshetra|Mahendragarh|Narnaul|Narwana|Nuh|Palwal|Panchkula|Panipat|Pehowa|Ratia|Rewari|Rohtak|Shahabad|Sirsa|Sonipat|Thanesar|Tohana|Yamunanagar'),
  region('HP', 'state', 'Himachal Pradesh', 'हिमाचल प्रदेश',
    'Baddi|Bilaspur|Chamba|Dalhousie|Dharamshala|Hamirpur|Jwalamukhi|Kangra|Kasauli|Keylong|Kufri|Kullu|Manali|Mandi|Nahan|Nalagarh|Nurpur|Palampur|Paonta Sahib|Rampur|Reckong Peo|Rohru|Shimla|Solan|Sundernagar|Una'),
  region('JH', 'state', 'Jharkhand', 'झारखंड',
    'Adityapur|Barhi|Basukinath|Bokaro Steel City|Chaibasa|Chas|Chatra|Deoghar|Dhanbad|Dumka|Garhwa|Giridih|Godda|Gumla|Hazaribagh|Jamshedpur|Jamtara|Khunti|Koderma|Latehar|Lohardaga|Madhupur|Medininagar|Pakur|Phusro|Rajrappa|Ramgarh|Ranchi|Sahibganj|Seraikela|Simdega'),
  region('KA', 'state', 'Karnataka', 'कर्नाटक',
    'Badami|Bagalkot|Ballari|Belagavi|Bengaluru|Bhadravati|Bidar|Chamarajanagar|Chikkaballapur|Chikkamagaluru|Chitradurga|Davanagere|Dharmasthala|Dharwad|Gadag|Gokarna|Hampi|Hassan|Haveri|Hosapete|Hubballi|Kalaburagi|Karwar|Kolar|Koppal|Madikeri|Mandya|Mangaluru|Mysuru|Raichur|Ramanagara|Shivamogga|Shravanabelagola|Sirsi|Sringeri|Tumakuru|Udupi|Vijayapura|Yadgir'),
  region('KL', 'state', 'Kerala', 'केरल',
    'Adoor|Alappuzha|Aluva|Angamaly|Attingal|Changanassery|Chalakudy|Cherthala|Ernakulam|Ettumanoor|Guruvayur|Idukki|Irinjalakuda|Kalpetta|Kanhangad|Kannur|Kasaragod|Kayamkulam|Kochi|Kollam|Kottayam|Kozhikode|Kunnamkulam|Malappuram|Manjeri|Mattannur|Munnar|Muvattupuzha|Nedumangad|Neyyattinkara|Pala|Palakkad|Pathanamthitta|Payyannur|Perinthalmanna|Perumbavoor|Ponnani|Sabarimala|Taliparamba|Thalassery|Thiruvananthapuram|Thodupuzha|Thrissur|Tirur|Tripunithura|Vadakara|Varkala'),
  region('MP', 'state', 'Madhya Pradesh', 'मध्य प्रदेश',
    'Alirajpur|Amarkantak|Anuppur|Ashoknagar|Balaghat|Barwani|Betul|Bhind|Bhopal|Burhanpur|Chhatarpur|Chhindwara|Damoh|Datia|Dewas|Dhar|Dindori|Guna|Gwalior|Harda|Indore|Itarsi|Jabalpur|Jhabua|Katni|Khajuraho|Khandwa|Khargone|Maheshwar|Maihar|Mandla|Mandsaur|Mhow|Morena|Multai|Nagda|Narmadapuram|Narsinghpur|Neemuch|Omkareshwar|Orchha|Pachmarhi|Panna|Pithampur|Raisen|Rajgarh|Ratlam|Rewa|Sagar|Sanchi|Satna|Sehore|Sendhwa|Seoni|Shahdol|Shajapur|Sheopur|Shivpuri|Sidhi|Singrauli|Tikamgarh|Ujjain|Umaria|Vidisha'),
  region('MH', 'state', 'Maharashtra', 'महाराष्ट्र',
    'Achalpur|Ahmednagar|Akola|Alandi|Alibag|Ambajogai|Amravati|Aurangabad|Baramati|Beed|Bhandara|Bhiwandi|Bhusawal|Buldhana|Chandrapur|Chiplun|Dhule|Gadchiroli|Gondia|Hingoli|Ichalkaranji|Jalgaon|Jalna|Jejuri|Kalyan|Karad|Kolhapur|Latur|Lonavala|Mahabaleshwar|Malegaon|Mira-Bhayandar|Mumbai|Nagpur|Nanded|Nandurbar|Nashik|Navi Mumbai|Osmanabad|Palghar|Pandharpur|Panvel|Parbhani|Pimpri-Chinchwad|Pune|Ratnagiri|Sangli|Satara|Sawantwadi|Shirdi|Solapur|Thane|Trimbakeshwar|Udgir|Ulhasnagar|Vasai-Virar|Wai|Wardha|Washim|Yavatmal'),
  region('MN', 'state', 'Manipur', 'मणिपुर',
    'Bishnupur|Chandel|Churachandpur|Imphal|Jiribam|Kakching|Kangpokpi|Moirang|Senapati|Tamenglong|Thoubal|Ukhrul'),
  region('ML', 'state', 'Meghalaya', 'मेघालय',
    'Ampati|Baghmara|Cherrapunji|Jowai|Khliehriat|Mawkyrwat|Nongpoh|Nongstoin|Resubelpara|Shillong|Tura|Williamnagar'),
  region('MZ', 'state', 'Mizoram', 'मिज़ोरम',
    'Aizawl|Champhai|Hnahthial|Khawzawl|Kolasib|Lawngtlai|Lunglei|Mamit|Saiha|Saitual|Serchhip'),
  region('NL', 'state', 'Nagaland', 'नागालैंड',
    'Dimapur|Kiphire|Kohima|Longleng|Mokokchung|Mon|Peren|Phek|Tuensang|Wokha|Zunheboto'),
  region('OD', 'state', 'Odisha', 'ओडिशा',
    'Angul|Balangir|Balasore|Bargarh|Baripada|Barbil|Berhampur|Bhadrak|Bhawanipatna|Bhubaneswar|Boudh|Cuttack|Deogarh|Dhenkanal|Jagatsinghpur|Jajpur|Jeypore|Jharsuguda|Kendrapara|Kendujhar|Konark|Koraput|Malkangiri|Nabarangpur|Nayagarh|Nuapada|Paradip|Phulbani|Puri|Rayagada|Rourkela|Sambalpur|Sonepur|Sundargarh|Talcher'),
  region('PB', 'state', 'Punjab', 'पंजाब',
    'Abohar|Amritsar|Anandpur Sahib|Barnala|Batala|Bathinda|Dera Bassi|Faridkot|Fatehgarh Sahib|Fazilka|Ferozepur|Gurdaspur|Hoshiarpur|Jagraon|Jalandhar|Kapurthala|Kharar|Khanna|Ludhiana|Malerkotla|Mandi Gobindgarh|Mansa|Moga|Mohali|Muktsar|Nawanshahr|Pathankot|Patiala|Phagwara|Rajpura|Rupnagar|Sangrur|Sirhind|Tarn Taran|Zirakpur'),
  region('RJ', 'state', 'Rajasthan', 'राजस्थान',
    'Abu Road|Ajmer|Alwar|Balotra|Banswara|Baran|Barmer|Beawar|Bharatpur|Bhilwara|Bhiwadi|Bikaner|Bundi|Chittorgarh|Churu|Dausa|Dholpur|Dungarpur|Hanumangarh|Hindaun|Jaipur|Jaisalmer|Jalore|Jhalawar|Jhunjhunu|Jodhpur|Karauli|Khatushyamji|Kishangarh|Kota|Ladnun|Mount Abu|Nagaur|Nathdwara|Pali|Pratapgarh|Pushkar|Rajsamand|Ranakpur|Salasar|Sawai Madhopur|Sikar|Sirohi|Sri Ganganagar|Sujangarh|Tonk|Udaipur'),
  region('SK', 'state', 'Sikkim', 'सिक्किम',
    'Gangtok|Gyalshing|Jorethang|Mangan|Namchi|Pakyong|Pelling|Rangpo|Ravangla|Singtam|Soreng'),
  region('TN', 'state', 'Tamil Nadu', 'तमिलनाडु',
    'Ambur|Arakkonam|Ariyalur|Avadi|Chengalpattu|Chennai|Chidambaram|Coimbatore|Cuddalore|Dharmapuri|Dindigul|Erode|Hosur|Kallakurichi|Kanchipuram|Kanyakumari|Karaikudi|Karur|Kodaikanal|Kovilpatti|Krishnagiri|Kumbakonam|Madurai|Mayiladuthurai|Mettupalayam|Nagapattinam|Nagercoil|Namakkal|Neyveli|Palani|Perambalur|Pollachi|Pudukkottai|Rajapalayam|Ramanathapuram|Rameswaram|Ranipet|Salem|Sivaganga|Sivakasi|Srirangam|Tambaram|Tenkasi|Thanjavur|Theni|Thiruvallur|Thiruvarur|Thoothukudi|Tiruchendur|Tiruchirappalli|Tirunelveli|Tirupathur|Tiruppur|Tiruvannamalai|Udhagamandalam|Vaniyambadi|Vellore|Viluppuram|Virudhunagar'),
  region('TS', 'state', 'Telangana', 'तेलंगाना',
    'Adilabad|Armoor|Basar|Bhadrachalam|Bhongir|Gadwal|Hanamkonda|Hyderabad|Jagtial|Jangaon|Kamareddy|Karimnagar|Khammam|Kodad|Kothagudem|Mahabubabad|Mahabubnagar|Mancherial|Medak|Medchal|Miryalaguda|Nalgonda|Narayanpet|Nirmal|Nizamabad|Peddapalli|Sangareddy|Secunderabad|Siddipet|Suryapet|Vemulawada|Vikarabad|Wanaparthy|Warangal|Yadadri|Zaheerabad'),
  region('TR', 'state', 'Tripura', 'त्रिपुरा',
    'Agartala|Ambassa|Belonia|Bishalgarh|Dharmanagar|Kailasahar|Kamalpur|Khowai|Sabroom|Sonamura|Teliamura|Udaipur'),
  region('UP', 'state', 'Uttar Pradesh', 'उत्तर प्रदेश',
    'Agra|Akbarpur|Aligarh|Amethi|Amroha|Auraiya|Ayodhya|Azamgarh|Baghpat|Bahraich|Ballia|Balrampur|Banda|Barabanki|Bareilly|Barsana|Basti|Bhadohi|Bhinga|Bijnor|Budaun|Bulandshahr|Chandauli|Chitrakoot|Chunar|Deoband|Deoria|Etah|Etawah|Farrukhabad|Fatehpur|Firozabad|Ghaziabad|Ghazipur|Gonda|Gorakhpur|Govardhan|Greater Noida|Hamirpur|Hapur|Hardoi|Hathras|Jaunpur|Jhansi|Kannauj|Kanpur|Kasganj|Kaushambi|Khalilabad|Khurja|Kushinagar|Lakhimpur|Lalitpur|Lucknow|Maharajganj|Mahoba|Mainpuri|Mathura|Mau|Meerut|Mirzapur|Moradabad|Muzaffarnagar|Naimisharanya|Noida|Orai|Pilibhit|Pratapgarh|Prayagraj|Raebareli|Rampur|Saharanpur|Sambhal|Shahjahanpur|Shamli|Sikandrabad|Siddharthnagar|Sitapur|Sonbhadra|Sultanpur|Unnao|Varanasi|Vrindavan'),
  region('UK', 'state', 'Uttarakhand', 'उत्तराखंड',
    'Almora|Badrinath|Bageshwar|Bhimtal|Chamoli|Champawat|Dehradun|Devprayag|Gopeshwar|Haldwani|Haridwar|Joshimath|Karnaprayag|Kashipur|Kedarnath|Khatima|Kichha|Kotdwar|Lansdowne|Mussoorie|Nainital|Pauri|Pithoragarh|Ranikhet|Rishikesh|Roorkee|Rudraprayag|Rudrapur|Srinagar Garhwal|Tanakpur|Tehri|Uttarkashi'),
  region('WB', 'state', 'West Bengal', 'पश्चिम बंगाल',
    'Alipurduar|Asansol|Balurghat|Bankura|Barasat|Barrackpore|Basirhat|Baharampur|Bardhaman|Bishnupur|Bolpur|Chandannagar|Contai|Cooch Behar|Dakshineswar|Darjeeling|Diamond Harbour|Digha|Durgapur|English Bazar|Haldia|Howrah|Jalpaiguri|Jhargram|Kalimpong|Kalyani|Kharagpur|Kolkata|Krishnanagar|Malda|Mayapur|Medinipur|Nabadwip|Purulia|Raiganj|Raniganj|Serampore|Siliguri|Suri|Tamluk|Tarakeswar'),

  // ---- Union Territories ----
  region('AN', 'ut', 'Andaman and Nicobar Islands', 'अंडमान और निकोबार द्वीप समूह',
    'Campbell Bay|Car Nicobar|Diglipur|Havelock Island|Little Andaman|Mayabunder|Port Blair|Rangat'),
  region('CH', 'ut', 'Chandigarh', 'चंडीगढ़', 'Chandigarh'),
  region('DH', 'ut', 'Dadra and Nagar Haveli and Daman and Diu', 'दादरा और नगर हवेली तथा दमन और दीव',
    'Dadra|Daman|Diu|Silvassa'),
  region('DL', 'ut', 'Delhi', 'दिल्ली',
    'Delhi|Dwarka|Najafgarh|Narela|New Delhi|Rohini|Saket|Shahdara'),
  region('JK', 'ut', 'Jammu and Kashmir', 'जम्मू और कश्मीर',
    'Akhnoor|Anantnag|Bandipora|Baramulla|Budgam|Doda|Ganderbal|Gulmarg|Jammu|Kathua|Katra|Kishtwar|Kulgam|Kupwara|Pahalgam|Poonch|Pulwama|Rajouri|Ramban|Reasi|Samba|Shopian|Sopore|Srinagar|Udhampur'),
  region('LA', 'ut', 'Ladakh', 'लद्दाख', 'Diskit|Drass|Kargil|Leh|Padum'),
  region('LD', 'ut', 'Lakshadweep', 'लक्षद्वीप',
    'Agatti|Amini|Andrott|Bitra|Chetlat|Kadmat|Kalpeni|Kavaratti|Kiltan|Minicoy'),
  region('PY', 'ut', 'Puducherry', 'पुदुचेरी', 'Karaikal|Mahe|Puducherry|Yanam'),
];

export const getRegion = (code: string): IndiaRegion | undefined => INDIA_REGIONS.find((r) => r.code === code);

/** Removes control characters and < >, collapses whitespace. */
export const sanitizePlaceText = (s: string): string =>
  String(s || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const MAX_PLACE_QUERY = 120;
const MIN_PLACE_QUERY = 2;

/**
 * Builds the canonical query sent to /kundli/generate and /kundli/match:
 *  - "<Place>, <State>, India" for a listed place,
 *  - "<custom>, <State>, India" for "Other city / town in <State>",
 *  - "<custom>" for outside India.
 * Returns '' while the selection is incomplete. Never longer than 120 chars (backend limit), never contains
 * control characters or < >.
 */
export function composePlaceQuery(stateCode: string, place: string, custom = ''): string {
  const finish = (q: string) => (q.length >= MIN_PLACE_QUERY ? q : '');
  const customClean = sanitizePlaceText(custom);

  if (stateCode === STATE_OUTSIDE_INDIA) {
    return finish(customClean.slice(0, MAX_PLACE_QUERY).trim());
  }

  const reg = getRegion(stateCode);
  if (!reg) return '';
  const suffix = `, ${reg.nameEn}, India`;

  if (place === PLACE_OTHER_IN_STATE) {
    if (customClean.length < MIN_PLACE_QUERY) return '';
    const room = MAX_PLACE_QUERY - suffix.length;
    const head = customClean.slice(0, Math.max(room, 0)).trim();
    return head ? finish(`${head}${suffix}`) : '';
  }

  if (!place || !reg.places.includes(place)) return '';
  return finish(`${place}${suffix}`);
}
