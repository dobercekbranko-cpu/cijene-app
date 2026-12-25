"""What the 26 chains together say about a product: a readable name, its category, and which
products are the same thing in another pack ("noodles 75 g" and "noodles 5x75 g").

Every chain writes its own, often shortened, name. One name alone is a weak witness; all of them
together are a good one. Everything here works on match_products.Item objects and needs no database.
"""
import copy
import re
from collections import Counter, defaultdict
from statistics import median

# ---------------------------------------------------------------- categories
#
# (id, department, code, Croatian name). Ids are stored in products.cat: never reuse or renumber.
CATEGORIES = [
    (1, "Voće i povrće", "voce", "Voće"), (2, "Voće i povrće", "povrce", "Povrće i salate"),
    (10, "Kruh i peciva", "kruh", "Kruh i tost"), (11, "Kruh i peciva", "peciva", "Peciva i kolači"),
    (20, "Mliječno i jaja", "mlijeko", "Mlijeko"), (21, "Mliječno i jaja", "jogurt", "Jogurt i kefir"),
    (22, "Mliječno i jaja", "sir", "Sir"), (23, "Mliječno i jaja", "maslac", "Maslac i margarin"),
    (24, "Mliječno i jaja", "vrhnje", "Vrhnje i namazi"), (25, "Mliječno i jaja", "jaja", "Jaja"),
    (26, "Mliječno i jaja", "deserti", "Mliječni deserti"),
    (27, "Mliječno i jaja", "biljni-napici", "Biljni napici"),
    (30, "Meso i riba", "piletina", "Piletina i puretina"), (31, "Meso i riba", "meso", "Svinjetina, junetina i drugo meso"),
    (32, "Meso i riba", "salame", "Salame, šunka i slanina"), (33, "Meso i riba", "kobasice", "Kobasice i hrenovke"),
    (34, "Meso i riba", "pastete", "Paštete i mesne konzerve"), (35, "Meso i riba", "riba", "Riba i plodovi mora"),
    (36, "Meso i riba", "riblje-konzerve", "Tuna i riblje konzerve"),
    (40, "Smrznuto", "sladoled", "Sladoled"), (41, "Smrznuto", "smrznuto-povrce", "Smrznuto povrće i voće"),
    (42, "Smrznuto", "smrznuta-jela", "Smrznuta tijesta i jela"),
    (50, "Osnovne namirnice", "brasno", "Brašno i sve za kolače"), (51, "Osnovne namirnice", "secer", "Šećer i sol"),
    (52, "Osnovne namirnice", "ulje", "Ulje i ocat"), (53, "Osnovne namirnice", "riza", "Riža, grah i žitarice"),
    (54, "Osnovne namirnice", "tjestenina", "Tjestenina"), (55, "Osnovne namirnice", "juhe", "Juhe i instant jela"),
    (56, "Osnovne namirnice", "umaci", "Umaci i kečap"), (57, "Osnovne namirnice", "zacini", "Začini"),
    (58, "Osnovne namirnice", "konzerve", "Kiselo i konzervirano povrće"),
    (59, "Osnovne namirnice", "pahuljice", "Pahuljice i müsli"), (60, "Osnovne namirnice", "slatki-namazi", "Med, džem i slatki namazi"),
    (70, "Slatko i slano", "cokolada", "Čokolada i pralinei"), (71, "Slatko i slano", "keksi", "Keksi i vafli"),
    (72, "Slatko i slano", "bomboni", "Bomboni i žvakaće"), (73, "Slatko i slano", "grickalice", "Čips i grickalice"),
    (74, "Slatko i slano", "orasasti", "Orašasti plodovi i suho voće"),
    (80, "Pića", "voda", "Voda"), (81, "Pića", "sokovi", "Sokovi i sirupi"), (82, "Pića", "gazirano", "Gazirana i energetska pića"),
    (83, "Pića", "pivo", "Pivo"), (84, "Pića", "vino", "Vino"), (85, "Pića", "zestoka", "Žestoka pića"),
    (86, "Pića", "kava", "Kava"), (87, "Pića", "caj", "Čaj i kakao"),
    (100, "Djeca", "djecja-hrana", "Dječja hrana"), (101, "Djeca", "pelene", "Pelene i njega djeteta"),
    (110, "Higijena i ljepota", "kosa", "Kosa"), (111, "Higijena i ljepota", "tijelo", "Tuširanje i njega tijela"),
    (112, "Higijena i ljepota", "zubi", "Zubi"), (113, "Higijena i ljepota", "dezodoransi", "Dezodoransi i parfemi"),
    (114, "Higijena i ljepota", "lice", "Lice i šminka"), (115, "Higijena i ljepota", "ulosci", "Higijenski ulošci"),
    (116, "Higijena i ljepota", "brijanje", "Brijanje"), (117, "Higijena i ljepota", "papir", "Toaletni papir i maramice"),
    (120, "Kućanstvo", "rublje", "Pranje rublja"), (121, "Kućanstvo", "posude", "Pranje posuđa"),
    (122, "Kućanstvo", "ciscenje", "Čišćenje"), (123, "Kućanstvo", "vrecice", "Vrećice, folije i salvete"),
    (124, "Kućanstvo", "svijece", "Svijeće, baterije i žarulje"), (125, "Kućanstvo", "kuhinja", "Posuđe i kuhinjski pribor"),
    (130, "Ljubimci", "macke", "Za mačke"), (131, "Ljubimci", "psi", "Za pse"), (132, "Ljubimci", "zivotinje", "Za druge životinje"),
    (140, "Ostalo", "skola", "Škola i ured"), (141, "Ostalo", "igracke", "Igračke i ukrasi"),
    (142, "Ostalo", "odjeca", "Odjeća i obuća"), (143, "Ostalo", "alat", "Alat, auto i vrt"),
    (144, "Ostalo", "tehnika", "Tehnika"), (145, "Ostalo", "duhan", "Duhan"),
]
CAT_ID = {code: i for i, _, code, _ in CATEGORIES}
CAT_CODE = {i: code for i, _, code, _ in CATEGORIES}

# Rules on the folded name (lowercase, no č/ć/š/ž/đ), tried in this order; the first that fits is
# that name's vote. Things that are not food come first ("čokolada" on a shower gel), then food
# whose name mentions other food ("sladoled od jagode"), then the plain foods.
W = r"(?<![a-z0-9])"   # start of a word
E = r"(?![a-z0-9])"    # end of a word
RULES = [(c, re.compile(p)) for c, p in [
    ("duhan", rf"cigaret|{W}duhan|{W}terea|{W}iqos|{W}vuse|{W}heets|{W}neo sticks|e-tekucin|{W}snus|{W}velo {W}|cigaril|{W}rizle|{W}filteri za cig|upaljac"),
    ("macke", rf"{W}(za |hrana )?(mack|mace|mac\.|macj)|whiskas|{W}felix|{W}kitekat|{W}sheba{E}|{W}gourmet (gold|perle|mon)|friskies|catsan|{W}purina (one|pro)|{W}kitty|{W}cat (chow|food)|{W}cats?{E}"),
    ("psi", rf"{W}(za |hrana )?(pse|pas|psa|psec|psi){E}|{W}hra[a-z.]* ?(za )?(ps[ae]?|p)\.|pedigree|{W}chappi|{W}cesar{E}|{W}dog(gy|s)?{E}|{W}darling|{W}dentastix|{W}frolic"),
    ("zivotinje", rf"za (ptice|papig|zeceve|glodavc|hrck|kokos|nesilic|svinje|piliceg? gotov|stoku)|{W}krmn|{W}krma{E}|ribice za akv|kanarin|sjemenke za pt|{W}vitakraft"),
    ("igracke", rf"igrack|{W}igra {E}|{W}lego{E}|{W}lutka|{W}barbie|{W}puzzl|{W}plis|{W}kocke za|{W}slagalic|{W}drustvena|{W}bojanka|{W}slikovnic|hot wheels|{W}ukras|{W}balon|{W}kinder joy igr|{W}dekorac|{W}deko{E}|{W}bozicn[a-z]+ (kugl|lampic|vijen|carap)|lampice|{W}borovi|{W}girland|{W}aranzman|{W}masna {W}|{W}paradi|{W}figuric"),
    ("djecja-hrana", rf"{W}hipp{E}|{W}bebi|{W}bebil|aptamil|{W}frutek|{W}cokolino|{W}nan{E}|dojenc|{W}djecj[a-z]+ (hrana|kas)|{W}humana|{W}milupa|{W}kasic|{W}nestum|{W}novalac|{W}kas\. ?(voc|za)|{W}lino (kas|frut|pire)|{W}juhica|pire (voc|jabuk[a-z]* i)"),
    ("pelene", rf"{W}pelen|{W}pampers|{W}dudic|{W}bocic[a-z]* za|{W}baby|{W}becutan|{W}violeta baby|{W}huggies|{W}dada{E}|{W}bibi{E}|{W}nuk{E}|{W}chicco|{W}canpol|{W}johnson[a-z' ]* baby|{W}djecj[a-z]+ (sampon|krema|sapun|kup|ulje|losion|vlazn)"),
    ("ulosci", rf"{W}ulos[ck]|{W}ulosci|{W}tampon|{W}always{E}|{W}ob (pro|norm|orig|super)|{W}o\.b\.|{W}carefree|{W}libresse|{W}naturella|{W}dnevni ul|{W}tena{E}|{W}inkontin|{W}bella (perfecta|panty|norm)|{W}kondom|{W}prezervativ|{W}durex|{W}lubrikant"),
    ("brijanje", rf"brijan|{W}britv|{W}gillette|{W}wilkinson|{W}brijac|{W}zilet|{W}venus {W}|poslije brij|after ?shave|depilac|{W}veet{E}"),
    ("zubi", rf"{W}zub|{W}past[a-z.]* ?(za )?zub|{W}colgate|{W}sensodyne|{W}kalodont|{W}oral.?b|{W}aquafresh|{W}vademecum|{W}listerine|{W}parodontax|{W}lacalut|{W}elmex|{W}blend-?a|{W}cetkic[a-z]* za zub|{W}vod[a-z.]+ (za )?(usta|ispir)|{W}plidenta|{W}signal (white|cav|family|long)|{W}interdent|{W}zubaln|{W}corega|{W}protefix"),
    ("papir", rf"toalet[a-z.]* ?pap|toal\. ?pap|{W}toa\.? ?pap|{W}wc papir|{W}pap[a-z.]* ?(toalet|rucn|maram)|{W}papirnat[a-z]+ (rucn|maram)|{W}maramic|{W}rucnic[a-z]* papir|{W}pap\. ?ruc|{W}ubrus|{W}kuhinjsk[a-z]+ (rol|papir|rucn)|{W}vlazn[a-z.]+ (mar|toal)|{W}vl\. ?mar|{W}zewa|{W}paloma{E}|{W}perfex|{W}toaletni"),
    ("rublje", rf"za (pranje )?(rublj|vesa|ves{E})|{W}deterdz[a-z.]*(?!.*(posud|sude))|{W}det\. ?(za r|ariel|persil|faks|tek|pra)|{W}omeksiv|{W}omek\.|{W}ariel|{W}persil|{W}faks{E}|{W}lenor|{W}silan{E}|{W}perwoll|{W}vanish|{W}ornel|{W}weisser|{W}coccolino|{W}dash{E}|{W}bonux|{W}rex{E}|{W}prasak za|{W}kapsule za pranj|{W}woolite|{W}lovela|{W}dixan|{W}varikin|{W}arf{E}|{W}calgon|za odstranj[a-z]+ mrlj|{W}mrlj"),
    ("posude", rf"(za |pranje )(pranje )?(posud|sude|sud\.)|{W}det[a-z.]* ?(za )?(posud|sud)|{W}fairy|{W}jar (tekuc|plat|limun|lemon)|{W}somat|{W}finish{E}|{W}cif posud|{W}likvi|{W}pril{E}|{W}perilic|{W}tablete za (stroj|per)|{W}spuzv|{W}zic[ae] za"),
    ("ciscenje", rf"{W}(za |sred\.? ?(za )?|sredstvo za )(cisc|cis\.|ciscenj)|{W}domestos|{W}cif{E}|{W}ajax{E}|{W}bref{E}|{W}duck{E}|{W}wc (gel|osvj|net|duck|blok|cist|frisch|sred|cetk)|{W}cillit|{W}mr\.? ?(proper|muscl)|{W}don ?salt|{W}ace (izb|spr|clas|univ)|{W}varikin|{W}izbjelj|{W}osvjez[a-z.]+ (zrak|pros)|{W}air ?wick|{W}glade{E}|{W}ambi ?pur|{W}zog|{W}mop{E}|{W}metl|{W}krp[ae]|{W}partvis|{W}kanta|{W}rukavic[ea]|za (podove|stakl[oa]|kupaon|kamenac|parket|namjestaj|odvod)|{W}odcepl|{W}insektic|{W}raid{E}|{W}biokill|{W}protiv (insek|komar|moljac|mrava|zohar)|{W}dezinf|{W}solna kis|{W}arekina|{W}cekin{E}|{W}sidol|{W}pronto{E}|{W}asepsol"),
    ("vrecice", rf"{W}vrec[a-z.]* ?(za )?(smec|zamrz|led|usis|kruh|pec|hra|zip|xl|\d)|{W}vre[cc]\. za|{W}alu(minijsk[a-z]+)? ?(foli|poslu)|{W}folij|{W}papir za pec|{W}pek ?papir|{W}salvet|{W}rolo smec|{W}prozirna fol|{W}cackalic|{W}slamk|{W}pvc cas|{W}case (plast|pap|pvc|jednok)|{W}tanjur[a-z]* (plast|pap|pvc|jednok)|jednokratn"),
    ("svijece", rf"{W}svijec|{W}svjec|{W}lampion|{W}lumin|{W}baterij|{W}duracell|{W}varta{E}|{W}energizer|{W}zarulj|{W}led (zar|e27|e14|lamp|svj)|{W}produzn|{W}sibic|{W}zigic"),
    ("kosa", rf"{W}sampon|{W}samp\.|{W}regenerator|{W}za kos|{W}boj[ae] za kos|{W}head ?(&|and) ?should|{W}pantene|{W}elseve|{W}schauma|{W}syoss|{W}palette{E}|{W}garnier (color|olia|fruct)|{W}fructis|{W}lak za kos|{W}pjena za kos|{W}gliss|{W}taft{E}|{W}wella|{W}casting|{W}preference|{W}color natur|{W}gel za kos|{W}balzam za kos|{W}nizoral|{W}koloran|{W}londa|{W}cetka za kos|{W}cesalj"),
    ("dezodoransi", rf"{W}dez[ao]d|{W}deo{E}|{W}deo\.|{W}antipersp|{W}roll ?-?on|{W}rexona|{W}axe{E}|{W}fa (deo|spr|men)|{W}old spice|{W}parfem|{W}parf\.|{W}edt{E}|{W}edp{E}|{W}toal[a-z.]* voda|{W}kolonjsk|{W}adidas (dez|deo|spr|edt)|{W}borotalco|{W}str8|{W}denim{E}(?!.*(hlac|jakn))"),
    ("lice", rf"{W}za lic|{W}masker[ae]|{W}maskar|{W}ruz{E} (za|us)|{W}ruz za|{W}lak za nok|{W}puder(?!.*sec)|{W}korektor|{W}micel|{W}mic\. ?vod|{W}tonik za|{W}serum|{W}krema (dnev|noc|hidr|protiv|za li)|{W}dnevna kr|{W}nocna kr|{W}olay|{W}loreal|{W}l'oreal|{W}revitalift|{W}maybelline|{W}essence|{W}catrice|{W}olovk[a-z]* za (oci|obrv|usne)|{W}sjenil|{W}aceton|{W}skidac|{W}za usne|{W}labello|{W}vate? |{W}blazinic|{W}stapic[a-z]* za usi|{W}umjetn[a-z]+ trep|{W}eveline|{W}afrodita"),
    ("tijelo", rf"{W}gel za tus|{W}tus|{W}kupk|{W}sapun|{W}losion|{W}mlijeko za ti?j|{W}za tijelo|{W}za ruke|{W}krema za ru|{W}nivea|{W}dove{E}|{W}palmolive|{W}suncan|{W}spf|{W}za suncanj|{W}after sun|{W}neutrogena|{W}atrix|{W}biobaza|{W}lactacyd|{W}intimn|{W}piling|{W}ulje za (tij|mas)|{W}melem|{W}le petit|{W}fa (gel|sap)|{W}za stopala|{W}flaster|{W}hansaplast|{W}spuzva za kup|{W}pjena za kup"),
    ("skola", rf"{W}biljeznic|{W}olovk|{W}kemijsk[a-z]+ (olov|tip)|{W}flomast|{W}bojic|{W}gumic[a-z]* za bris|{W}ljepil|{W}sel[o]?tejp|{W}ljepljiv[a-z]+ trak|{W}fascik|{W}registrat|{W}kuvert|{W}omotnic|{W}papir (a4|kopir|foto|ukras)|{W}fotokop|{W}pernic|{W}skolsk|{W}ruksak|{W}tempere|{W}vodene boj|{W}kist|{W}skare|{W}cestitk|{W}ukrasn[a-z]+ (papir|vrec)|{W}novin|{W}casopis|{W}knjig|{W}kalendar|{W}rokovnik|{W}marker|{W}siljilo"),
    ("odjeca", rf"{W}majic|{W}carap|{W}hlac|{W}gacic|{W}gace|{W}bokseric|{W}boxer|{W}grudnj|{W}pidzam|{W}jakn[ae]|{W}papuc|{W}cipel|{W}tenisic|{W}cizm|{W}haljin|{W}kosulj|{W}tajic|{W}sal{E}|{W}kap[ae] {W}|{W}trenirk|{W}dukseric|{W}puloveri|{W}sandal|{W}natikac|{W}remen|{W}rucnik|{W}posteljin|{W}jastu[kc]|{W}plaht|{W}deka{E}|{W}torb[ae]|{W}hulahop|{W}stramp|{W}cinz|{W}kupac[a-z]+ kos|{W}bade mant|{W}ogrtac|{W}stolnjak"),
    ("tehnika", rf"{W}usisavac|{W}televiz|{W}tv {W}|{W}slusalic|{W}zvucnik|{W}mobitel|{W}punjac|{W}usb|{W}kabel|{W}lapto|{W}tablet (sam|len|a\d)|{W}bluetooth|{W}toster|{W}mikser|{W}blender|{W}glacal|{W}kuhalo|{W}aparat za|{W}fen{E}|{W}susilo|{W}hladnjak|{W}perilica rub|{W}pecnica (el|ugr)|{W}friteza|{W}grijalic|{W}ventilat|{W}klima ur|{W}vaga (kuh|oso)|{W}pametni sat|{W}mikrovaln|{W}monitor{E}|{W}memorij|{W}daljinsk"),
    ("kuhinja", rf"{W}tava|{W}lonac|{W}lonc|{W}serp|{W}zdjel|{W}salic[ae]|{W}cas[ae] (za|stak|vin|piv|set|\d)|{W}tanjur|{W}noz{E}|{W}nozev|{W}vilic|{W}zlica|{W}zlic|{W}kutij[a-z]* za|{W}posud[ae] za|{W}daska za|{W}ribez|{W}cjedil|{W}otvarac|{W}termos|{W}boca za|{W}staklenk|{W}kalup|{W}pladanj|{W}podmetac|{W}vrc |{W}pribor za jelo|{W}dzezv|{W}kuhac[ae]|{W}cediljk|{W}mlin za|{W}tegl"),
    ("alat", rf"{W}cekic|{W}odvij|{W}klijest|{W}busilic|{W}vijak|{W}vijci|{W}cavl|{W}silikon|{W}boja za (zid|drvo|met)|{W}lak za drv|{W}kist za|{W}valjak|{W}auto ?(osig|kuk|sam|mir|prib|kozm)|{W}antifriz|{W}motorn[a-z]+ ulj|{W}ulje mot|{W}brisac|{W}tekucin[a-z]* za (vjet|stakl)|{W}guma za bic|{W}bicik|{W}kompresor|{W}zemlja za|{W}supstrat|{W}gnojiv|{W}sjeme (trav|sal|mrk|raj|cvij)|{W}tegla|{W}zardinj|{W}crijev|{W}grablj|{W}lopat|{W}kanister|{W}letvic|{W}ploc[a-z]+ (ker|osb)|{W}cement|{W}ljepilo za (ker|plo)|{W}briketi|{W}pelet|{W}drveni ugljen|{W}ugljen|{W}potpal|{W}rostilj {W}(kot|na|elek)|{W}sprej (za|boj)|{W}lokot|{W}utikac|{W}uticnic|{W}sador|{W}lakirn|{W}razrjed|{W}wd-?40|{W}lampa|{W}sator|{W}lezalj|{W}suncobran|{W}stolic|{W}cvijec|{W}orhidej|{W}sadnic|{W}lonca?nic"),

    ("sladoled", rf"{W}sladol|{W}slad\. |{W}korneto|{W}kornet{E}|{W}ledo (king|cornet|quatt|ice|snj|sand|max|twist)|{W}magnum{E}|{W}king (class|cok|van|mal)|{W}cornetto|{W}snjegulj|{W}haagen|{W}ben ?& ?jerr|{W}ice cream|{W}gelato|{W}leda? na stap|{W}grandissimo|{W}carte d"),
    ("bomboni", rf"{W}bombon|{W}bomb\. |{W}zvak|{W}zvac|{W}lizal|{W}haribo|{W}tic ?tac|{W}orbit{E}|{W}mentos|{W}gum[a-z.]* ?bom|{W}zele bom|{W}airwaves|{W}ricola|{W}skittles|{W}kiki{E}|{W}bronhi|{W}ki-ki|{W}halls{E}|{W}pez{E}|{W}marshmallow|{W}sljez|{W}negro{E}|{W}505 s|{W}toffif|{W}jelly|{W}hurikan|{W}winterfresh|{W}smint"),
    ("grickalice", rf"{W}cips|{W}chips|{W}chio{E}|{W}flips|{W}smoki|{W}kokic|{W}krek|{W}cracker|{W}grickal|{W}pringles|{W}stapic|{W}prutic|{W}tortill[a-z]* (chip|cips)|{W}tortilja (chip|cips)|{W}tuc{E}|{W}pereci? |{W}perec{E}|{W}ribic[ae] (slan|kras|snack)|{W}bake rolls|{W}bruschett|{W}snack[a-z]* (slan|krump|kik)|{W}cheetos|{W}doritos|{W}lays{E}|{W}lay's|{W}krumpirici|{W}slani |{W}clipsy|{W}pom ?bar|{W}monster munch|{W}gric|{W}galet|{W}rizin[a-z]+ krek"),
    ("keksi", rf"{W}keks|{W}vafel|{W}vafl|{W}napolit|{W}biskvit|{W}domacic|{W}jadro|{W}petit ?beurre|{W}piskot|{W}medenjac|{W}oreo|{W}cookie|{W}jaffa|{W}plazma|{W}albert{E}|{W}caj\.? ?(pec|kol)|{W}cajn[a-z]+ (pec|kol)|{W}manner|{W}noblice|{W}bronhi keks|{W}belvita|{W}tortic|{W}moto{E}|{W}rolad|{W}7 ?days|{W}croissant (cok|7|kak|cho)|{W}kroasan (cok|7)|{W}muffin|{W}mafin|{W}brownie|{W}panettone|{W}panetone|{W}pandoro|{W}barni|{W}linzer|{W}paprenjac|{W}cokoladni prut|{W}loacker"),
    ("deserti", rf"{W}puding|{W}pud\. |{W}mlij[a-z.]* ?(des|riza|riz)|{W}desert|{W}monte{E}|{W}zott mon|{W}dukatino|{W}paula{E}|{W}panna|{W}tiramis|{W}mousse|{W}kinder (pingui|mlij|milk|maxi king)|{W}mlijecn[a-z]+ (odr|snit|riz)|{W}sutlij|{W}profiterol|{W}souffl|{W}creme? ?bru|{W}dr\.? ?oetker (pud|kr)|{W}krem[a-z]* (karamel|des)|{W}grisini na ml"),
    ("cokolada", rf"{W}cokol(?!.*(jogurt|mlijeko|pahulj|namaz|preljev|muesli))|{W}cok\. (?!.*(nam|mli))|{W}milka|{W}praline|{W}kinder|{W}bajader|{W}raffaell|{W}ferrero|{W}rocher|{W}snickers|{W}twix|{W}bounty{E}|{W}mars{E}|{W}kitkat|{W}kit kat|{W}lion{E}|{W}toblerone|{W}ritter|{W}lindt|{W}lindor|{W}dorina|{W}merci{E}|{W}m&m|{W}smarties|{W}banan[a-z]+ u cok|{W}desertn[a-z]+ (cok|plo)|{W}griotte|{W}cokoladn|{W}zivotinjsko|{W}bananic|{W}nestle (cok|des)|{W}after eight|{W}choco|{W}bar (protein|cok)|{W}protein[a-z]* (bar|plo|ploc)|{W}plocic|{W}energetska plo|{W}corny"),
    ("pahuljice", rf"{W}pahulj|{W}m[uu]e?sli|{W}musli|{W}granol|{W}corn ?flak|{W}cornflak|{W}nesquik (pah|kug|250|375|cer)|{W}cini ?mini|{W}chocapic|{W}zitaric[a-z]* (za dor|cok|pun)|{W}zobene|{W}zobna kas|{W}cokolino|{W}kellogg|{W}fitness{E} (pah|\d)|{W}posije|{W}lion cer|{W}kugl[a-z]+ cok"),
    ("slatki-namazi", rf"{W}med{E}|{W}dzem|{W}marmel|{W}pekmez|{W}nutella|{W}lino ?lada|{W}linolada|{W}namaz[a-z]* (cok|od lj|ljes|lesn|kik|kakao|duo|slat)|{W}krem[a-z]* (namaz|lj|cok|kik)|{W}cok[a-z.]* namaz|{W}viki krem|{W}eurokrem|{W}nugat krem|{W}maslac od kik|{W}kikiriki (maslac|krem)|{W}javorov|{W}agav|{W}ekstra dzem|{W}prelj?ev|{W}topping|{W}nadjev"),
    ("caj", rf"{W}caj(ev[a-z]*|a|u|i)?{E}(?!.*(pec|kol))|{W}kakao|{W}cedevita caj|{W}lipton|{W}teekanne|{W}pickwick|{W}franck caj|{W}cokol[a-z]+ topla|{W}topla cok|{W}toplu? cok|{W}kras ?expres|{W}kras express|{W}ovomaltin|{W}nesquik|{W}benquick|{W}indijski caj"),
    ("kava", rf"{W}kav[aeu]|{W}espresso|{W}cappuc|{W}capuc|{W}kapuc|{W}nescaf|{W}jacobs|{W}lavazza|{W}barcaffe|{W}dolce gusto|{W}nespresso|{W}tchibo|{W}franck (juh|jub|int|ice|3|cap|esp)|{W}latte{E}|{W}macchiat|{W}caffe|{W}coffee|{W}divka|{W}2u1|{W}3u1|{W}3 u 1|{W}ness{E}|{W}ice ?caff|{W}ledena kav|{W}minas|{W}illy{E}|{W}starbucks|{W}kapsul"),
    ("zestoka", rf"{W}rakij|{W}votk|{W}vodka|{W}gin{E}|{W}rum{E}|{W}whisk|{W}viski|{W}liker|{W}konjak|{W}brandy|{W}vinjak|{W}pelinkov|{W}jager|{W}jager|{W}tequil|{W}aperol|{W}campari|{W}martini|{W}travaric|{W}sljivovic|{W}lozovac|{W}lozov|{W}viljamovk|{W}medic[ae]|{W}orahovac|{W}amaro|{W}stock (84|brandy|prest)|{W}badel|{W}baileys|{W}bitter{E}(?!.*(lem|cok))|{W}cognac|{W}jack dan|{W}johnn|{W}ballant|{W}smirnoff|{W}maraschin|{W}absint|{W}komovic|{W}loza{E}|{W}orahovic|{W}jim beam"),
    ("pivo", rf"{W}piv[oaeu]|{W}radler|{W}ozujsk|{W}karlovack|{W}heineken|{W}osjeck|{W}pan (lag|zlat|\d)|{W}lasko{E}|{W}union (piv|rad|0)|{W}stella art|{W}corona{E}|{W}tuborg|{W}staropr|{W}budweis|{W}becks|{W}erdinger|{W}paulaner|{W}lager{E}|{W}ipa{E}|{W}cider|{W}somersby|{W}carlsberg|{W}velebitsk|{W}tomislav|{W}grif{E}|{W}bavaria"),
    ("vino", rf"{W}vin[oaeu]{E}|{W}grasevin|{W}malvazij|{W}plavac|{W}merlot|{W}cabernet|{W}chardon|{W}teran{E}|{W}postup{E}|{W}dingac|{W}posip|{W}rizling|{W}traminac|{W}sauvign|{W}frankovk|{W}pjenus|{W}prosec|{W}prosek|{W}sampanj|{W}zlahtin|{W}skrlet|{W}muskat|{W}babic{E}|{W}rose{E}|{W}cuv[ee]e|{W}pinot|{W}syrah|{W}shiraz|{W}zinfan|{W}bermet|{W}bambus|{W}kvalitetno (b|c)|{W}crljenak|{W}kujundz|{W}debit{E}|{W}portugizac|{W}stolno (b|c)|{W}spritz|{W}sangri|{W}kuhano vino"),
    ("gazirano", rf"{W}coca|{W}cola{E}|{W}kola{E}|{W}pepsi|{W}fanta|{W}sprite|{W}schweppes|{W}tonic|{W}cockta|{W}7 ?up|{W}orangina|{W}energ[a-z.]* (pic|nap|dri)|{W}energy|{W}red ?bull|{W}monster{E}|{W}hell{E}|{W}guarana|{W}gaz[a-z.]* (sok|pic|nap|bez)|{W}sok gaz|{W}bitter lem|{W}ginger|{W}sinalco|{W}pipi{E}|{W}mirinda|{W}jupi|{W}burn{E}|{W}rauch bul|{W}izotoni|{W}isoton|{W}gatorade|{W}powerade|{W}aloha|{W}orangeade|{W}narancada"),
    ("biljni-napici", rf"{W}(napitak|nap\.|mlijeko|pice|drink)[a-z ]*(od |biljn|bademov|sojin|zoben|kokos|rizin|badem|soj|zob)|{W}(sojin|bademov|zoben|rizin|kokosov|biljn)[a-z]+ (napit|mlij|pice|nap)|{W}alpro(?!.*(jog|des|vrh))|{W}soja drink|{W}oat ?ly|{W}joya|{W}oat{E} (dr|bar)|{W}natumi"),
    ("sokovi", rf"{W}sok{E}|{W}sok\.|{W}sokov|{W}nekt[a-z.]*|{W}sirup|{W}jamnic[a-z]* (vit|pro|sens)|{W}cedevit|{W}ledeni caj|{W}ice ?tea|{W}juice|{W}smoothie|{W}limunad|{W}cappy|{W}juicy|{W}vindi{E}|{W}fructal|{W}multivit|{W}capri|{W}tropic{E}|{W}pago{E}|{W}rauch|{W}vocn[a-z]+ (nap|sok|pice)|{W}nap[a-z.]* (vocn|od v|nar|jab)|{W}pfanner|{W}hidra|{W}frutabela|{W}dona{E}|{W}bravo{E}|{W}pingo|{W}aloe vera (na|dr|so)"),
    ("voda", rf"{W}voda{E}|{W}vod\. |{W}min[a-z.]* ?vod|{W}izvorsk|{W}jamnic|{W}jana{E}|{W}studena{E}|{W}radensk|{W}romerquel|{W}cetina{E}|{W}sarina|{W}mg mivel|{W}donat{E}|{W}kala{E}|{W}lipicki|{W}san pelleg|{W}evian|{W}bistra|{W}aqua (viv|pan|ne)"),
    ("riblje-konzerve", rf"{W}tun[aeiu]{E}|{W}tunj|{W}sardin[aeu](?!.*(svj|smrz|1 ?kg))|{W}rio mare|{W}eva (tun|sar|skus|slan|los)|{W}inc?un|{W}skus[ae] u|{W}pastet[a-z]* (tun|rib|sard|los)|{W}haring|{W}slani? inc|{W}riblj[a-z]+ (pas|sal|nam|konz)|{W}bakalar (na|nam|past)"),
    ("smrznuta-jela", rf"{W}pizz[ae](?!.*(zac|umak|sir|ris|bras))|{W}(smrz|zamrz|sm\.|zam\.)[a-z.]* ?(tije|lis|pizz|bur|kro|bras|pec|njok|okrug|strud|stap|pom|krumpir)|{W}burek|{W}lisnat|{W}tijesto (lis|vuc|za (pi|bu|sav)|kor)|{W}strudl|{W}okruglic|{W}pomfri|{W}pommes|{W}pomm|{W}kroket|{W}lasagn[a-z]+ (bol|smrz|40)|{W}ledo (tij|liz|pit|bur|str|piz|okr|pom)|{W}kore za|{W}corn dog|{W}pohan|{W}panir[a-z]+ (sir|lig|pil|stap)|{W}nuggets|{W}medaljon|{W}strukl|{W}zagorsk[a-z]+ stru|{W}njoki|{W}gnocchi|{W}knedl"),
    ("riba", rf"{W}rib[ae]{E}|{W}riblj|{W}losos|{W}oslic|{W}srdel|{W}orad[ae]|{W}brancin|{W}pastrv|{W}saran|{W}lignj|{W}hobotnic|{W}skamp|{W}kozic|{W}dagnj|{W}bakalar|{W}skus[aeu]|{W}list file|{W}pangas|{W}som{E}|{W}smud|{W}plod[a-z]+ mor|{W}sipa|{W}sipe|{W}surimi|{W}gavun|{W}girice|{W}zubatac|{W}lubin|{W}file (ose|osl|lis|pan|tun|los)|{W}kalamar|{W}aljask|{W}tun[a-z]+ (odr|ste|fil|svj)|{W}rakov|{W}jakobov|{W}muzgav|{W}kapitan|{W}skoljk"),
    ("smrznuto-povrce", rf"{W}(smrz|zamrz|sm\.|zam\.)[a-z.]* ?(gras|mah|spin|povr|voc|mal|jag|bor|vis|brok|mij|kuk|sumsk|cvje)|{W}ledo (gras|mah|spin|povr|voc|kuk|mjes|mal|vis|jag|brok|sum|fran)|{W}(gras|mahun|spin|povrc|brokul|malin|visnj|jagod|borovnic)[a-z]* (smrz|zamrz|ledo|sm\.)|{W}povrce za juh[a-z]* (smrz|ledo)|{W}franc[a-z.]+ mjes"),
    ("pastete", rf"{W}paste?t|{W}pastet|{W}argeta|{W}mesni nar|{W}mes\. ?nar|{W}gulas|{W}corned|{W}cevapi u|{W}govedi gul|{W}jetr[a-z]+ pas|{W}konzerv[a-z]* (mes|gov|svi)|{W}tripic|{W}filekic?|{W}fazol|{W}grah s (kob|mes|sla)|{W}sarma|{W}punjen[a-z]+ papr|{W}pileci paprik|{W}kokosj[a-z]+ pas|{W}cika"),
    ("kobasice", rf"{W}hrenov|{W}hren\.|{W}kobas|{W}kob\. |{W}cevap|{W}pljeskav|{W}debrec|{W}krvavic|{W}cesnjov|{W}safalad|{W}raznjic|{W}kranjsk|{W}pec[a-z]+ice{E}|{W}rostilj(sk)?|{W}burger(?!.*(pec|umak|kruh))|{W}frankfurt|{W}hot dog(?!.*(pec|kruh))|{W}za rostilj"),
    ("salame", rf"{W}salam|{W}sal\. |{W}sunk|{W}prsut|{W}slanin|{W}pancet|{W}kulen|{W}mortadel|{W}parizer|{W}buncek|{W}budola|{W}vratin[a-z]* (such|dim|susen)|{W}pec?enic|{W}zimsk|{W}tirolsk|{W}cajn[a-z]+ kob|{W}cajna{E}|{W}ekstra kob|{W}spek{E}|{W}cvarc|{W}cvarak|{W}svargl|{W}tlacenic|{W}dalmatin[a-z]+ pan|{W}extrawurst|{W}posebna|{W}lovack|{W}milansk|{W}bresaol|{W}purec[a-z]+ (prs|nar|sal|sun)|{W}pilec[a-z]+ (prs[a-z]* (nar|u o|del)|nar|sal|sun|par|eks)|{W}suho mes|{W}suh[ai] (vr|sun|reb)|{W}suhomes|{W}dimljen[a-z]+ (vr|reb|sun|bun)|{W}delikates|{W}chorizo|{W}pepperoni|{W}mesni nar|{W}rezanci sun|{W}pikov|{W}poli{E}|{W}hamburger ?slan"),
    ("piletina", rf"{W}pil[ei][a-z]*(?!.*(juh|okus|riz|umak|kock))|{W}pil\. (?!.*(juh|ok))|{W}pilet|{W}pure[ct][a-z]*|{W}puran|{W}kokos{E}|{W}pura{E}|{W}zabatak|{W}zabatac|{W}batak|{W}batac|{W}krilc|{W}patk[ae]|{W}patac|{W}guska|{W}kokosj[a-z]+ (jet|fil|zab)|{W}file pil"),
    ("meso", rf"{W}svinj|{W}svi\. |{W}sv\. (?!kr|mar|iv|jo|an)|{W}junet|{W}junec|{W}jun\. |{W}goved(?!.*(juh|kock|okus|ok\.))|{W}telet|{W}telec|{W}janj|{W}mljeven[a-z]* mes|{W}mes[oa]{E}|{W}lopatic|{W}kare|{W}kare{E}|{W}krmenad|{W}vrat{E}|{W}rebr|{W}but{E}|{W}lungic|{W}biftek|{W}ramstek|{W}steak|{W}odojak|{W}kunic|{W}zec{E}|{W}flam{E}|{W}bubrez|{W}jetr[ae]|{W}srce{E}|{W}mast (svi|dom)|{W}potrbus|{W}ossobuc|{W}goved[a-z]+ (kost|but|mlj)"),
    ("jaja", rf"{W}jaj[ae](?!.*(cok|kind|tjest|tijes|rez|ukr|boj|deko|surp))|{W}svjeza jaj|{W}prepelic"),
    ("maslac", rf"{W}masl[ao]c?{E}(?!.*(od kik|kikir|bad))|{W}maslac|{W}margarin|{W}margo|{W}rama{E}|{W}zvijezda (marg|omeg|za)|{W}omegol|{W}biljna mast|{W}vegetal[a-z]* mast|{W}ghee"),
    ("vrhnje", rf"{W}vrhnj|{W}vrh\. |{W}mileram|{W}namaz[a-z]*(?!.*(cok|ljes|kak|lesn))|{W}sir[a-z]* ?namaz|{W}philadelph|{W}abc (sir|sv|cl|kr|nam)|{W}abc{E}|{W}krem ?sir|{W}humus|{W}hummus|{W}slag|{W}kajmak|{W}zdenka (nam|krem)|{W}linea namaz|{W}tartuf[a-z]* nam|{W}tzatz|{W}cacik|{W}pavlak"),
    ("jogurt", rf"{W}jogurt|{W}jog\. |{W}kefir|{W}acidofil|{W}ab kult|{W}activia|{W}actimel|{W}skyr|{W}bifid|{W}b\.? ?aktiv|{W}aktiv (jog|voc)|{W}kiselo mlij|{W}kis[a-z.]* ?mlij|{W}ayran|{W}dukatos|{W}freska jog|{W}fruchtzw|{W}frutis|{W}vocni (jog|uzit)|{W}yog|{W}ab{E}(?! ?neg)|{W}probiot[a-z]+ (nap|jog)|{W}protein[a-z]* (jog|nap|sky|pud)|{W}lgg{E}|{W}bioaktiv"),
    ("mlijeko", rf"{W}mlijek|{W}mlij\.|{W}mlije?\. |{W}mlijec[a-z]+ nap|{W}cokol[a-z.]* mlij|{W}cok[a-z.]* mlij|{W}milk{E}|{W}sirutk|{W}kondenz"),
    ("sir", rf"{W}sir{E}(?!.*(cips|flip|krek))|{W}sir[aeiu]{E}|{W}sir\.|{W}sirn|{W}gaud|{W}edam|{W}ementa|{W}parmez|{W}parmig|{W}grana{E}|{W}mozz|{W}mozar|{W}mocar|{W}feta{E}|{W}trapist|{W}trappist|{W}cheddar|{W}brie{E}|{W}camemb|{W}gorgonz|{W}livada|{W}ricott|{W}skut[ae]|{W}mascarp|{W}paski|{W}podravec|{W}tost listic|{W}topljen|{W}zdenka{E}|{W}livanjsk|{W}travnic|{W}halloum|{W}burrata|{W}kackav|{W}tilzit|{W}pecorin|{W}provol|{W}dimsi|{W}sirel|{W}maasdam|{W}ribanac|{W}ribani s"),
    ("juhe", rf"{W}juh|{W}inst[a-z.]* ?(juh|rez|nood|jel)|{W}ins?\. ?juh|{W}nood|{W}nudl|{W}fini.?mini|{W}kock[aeu][a-z]* (za|gov|kok|pov|jus)|{W}kocke (gov|kok|pov)|{W}jusn|{W}bujon|{W}pire krump|{W}krump[a-z.]* pire|{W}ramen|{W}temeljac|{W}varivo|{W}ragu{E}|{W}cous ?cous s"),
    ("tjestenina", rf"{W}tjest|{W}tje\. |{W}tijest[aeo][a-z]* (jaj|za j|spag|pen|fus|zlat|mak|val)|{W}tij\. |{W}spaghet|{W}spaget|{W}makaron|{W}penne|{W}fusill|{W}rezanc|{W}tagliat|{W}farfal|{W}lasagn|{W}lazanj|{W}fuzi{E}|{W}mlinc|{W}barill|{W}tortelin|{W}tortell|{W}raviol|{W}rigat|{W}puzic|{W}vermicel|{W}fidelin|{W}pljukanc|{W}linguin|{W}cannel|{W}tarana|{W}krpic"),
    ("umaci", rf"{W}umak|{W}umac|{W}ketchup|{W}kecap|{W}majonez|{W}senf|{W}ajvar|{W}pesto|{W}bbq{E}|{W}tartar|{W}sos{E}|{W}pasat|{W}passat|{W}koncentrat|{W}rajcic[ae] (pas|kon|pel|sjec|dvos|usit)|{W}pel[a-z]+ rajc|{W}salsa|{W}dressing|{W}preljev za sal|{W}tabasco|{W}soja sos|{W}soj[a-z]+ um|{W}hren{E}|{W}pire raj|{W}pelat|{W}polpa|{W}sugo|{W}bolognese|{W}pindjur|{W}pindzur|{W}ljutenic"),
    ("konzerve", rf"{W}krastav[a-z]* (kis|ko|del|del|\d)|{W}krastavc|{W}kisel[a-z]+ (kup|kras|pap|povr)|{W}cikl[ae](?! svj| 1)|{W}masl[ai]n|{W}kapar[ei]|{W}kukuruz[a-z]* (sec|kon|sla|kok|zrn)|{W}secerac|{W}grasak(?!.*(smrz|ledo))|{W}grah (kon|crv|bij|lim|sar)|{W}mahun[ae] (kon|lim|rez)|{W}sampinjon[a-z]* (rez|kon|cij|u)|{W}feferon|{W}paprik[ae] (fil|pec|kis|rol|u o)|{W}kompot|{W}ananas (kol|kom|u)|{W}mijesana sal|{W}artic|{W}povrc[ae] u oct|{W}turs|{W}susen[a-z]+ rajc|{W}ukiselj"),
    ("zacini", rf"{W}zacin|{W}zac\. |{W}papar|{W}paprik[ae] .*mlj|{W}paprika (mlj|slat|ljut|dim)|{W}crvena papr|{W}vegeta{E}|{W}origano|{W}bosilj|{W}kurkum|{W}cimet|{W}curry|{W}ruzmar|{W}lovor|{W}persin (sus|lis|kot)|{W}cesnjak (gran|mlj|u pr)|{W}majcin|{W}kim{E}|{W}dodatak jel|{W}ukusno|{W}maggi|{W}knorr (zac|dod)|{W}muskat[a-z]+ or|{W}klinc|{W}chil[il] (mlj|u|pah)|{W}kotanyi"),
    ("secer", rf"{W}(?<!vanilin )(?<!vanil )secer{E}(?!.*(bez|vanil|u prah))|{W}sol{E}|{W}morska sol|{W}sol (kam|mor|kuh|sit)|{W}sladil|{W}stevi|{W}natreen|{W}fruktoz|{W}ksilit|{W}eritrit"),
    ("ulje", rf"{W}ulj[ea]|{W}ocat|{W}acet[oa]|{W}aceto|{W}jabucni oc|{W}vinski oc|{W}alkoholni oc|{W}balzamic|{W}octa"),
    ("brasno", rf"{W}bras|{W}kvas|{W}prasak za pec|{W}pras\. ?za|{W}vanilin|{W}vanil[a-z]* ?sec|{W}secer van|{W}secer u prah|{W}griz{E}|{W}palent|{W}pur[ae]{E}|{W}skrob|{W}gustin|{W}zelatin|{W}zelin|{W}mjesavin[a-z]* za|{W}smjes[a-z]* za|{W}mrvic|{W}dr\.? ?oetker|{W}dolcela|{W}krem[a-z]* (za|sn|van)|{W}slag krem|{W}kokos (bras|str|rib)|{W}kokosovo bras|{W}aroma|{W}glazur|{W}ekstrakt|{W}soda bik|{W}limunsk[a-z]+ kis|{W}fondan|{W}mrvice sec|{W}oblat|{W}kore za tor|{W}biskvit[a-z]+ kor|{W}cokolada za kuh"),
    ("riza", rf"{W}riz[aeo]|{W}grah|{W}lec[ae]|{W}slanut|{W}jecam|{W}heljd|{W}kus ?kus|{W}cous|{W}bulgur|{W}kvinoj|{W}quino|{W}proso|{W}soja (zrn|lju|kom|med)|{W}sojin[a-z]+ (lju|kom|med|odr)|{W}amarant|{W}chia|{W}lanen|{W}psenic|{W}kukuruz za kok|{W}rizoto|{W}rizot|{W}tofu|{W}seitan"),
    ("orasasti", rf"{W}kikirik|{W}badem|{W}ljesnj|{W}lj?esnik|{W}orah|{W}oras|{W}indijsk|{W}pistac|{W}sjemenk|{W}sjem\. |{W}susen[a-z]+ (voc|slj|mar|gro|bru|smo)|{W}suh[ae][a-z]* (slj|smo|mar|voc|gro)|{W}grozdic|{W}grozdj[a-z]* suh|{W}datulj|{W}datul|{W}brusnic[a-z]* sus|{W}suncokret|{W}bucin|{W}pinjol|{W}mix or|{W}student|{W}kokos rib"),
    ("kruh", rf"{W}kruh|{W}kr\. |{W}tost{E}|{W}toast|{W}dvopek|{W}baguet|{W}bagett|{W}ciabat|{W}pogac|{W}lepinj|{W}somun|{W}tortilj|{W}tortill|{W}francuz{E}|{W}prepecen|{W}pita kruh|{W}hljeb|{W}krusc|{W}vekn"),
    ("peciva", rf"{W}peciv|{W}pec\. |{W}kifl|{W}zeml|{W}krafn|{W}kroasan|{W}croiss|{W}pit[ae]{E}|{W}kolac|{W}kol\. |{W}tort[ae]|{W}savijac|{W}strud|{W}pogacic|{W}slanac|{W}slanic|{W}buhtl|{W}bureks|{W}puz |{W}puzic s|{W}fritul|{W}ustipc|{W}donut|{W}krostul|{W}orehnjac|{W}makovnjac|{W}orahnjac|{W}makovn|{W}pinc[ae]|{W}sirnic|{W}pletenic|{W}bucnic|{W}kremsnit|{W}zagrebac|{W}princes|{W}kuglof|{W}palacink|{W}sendvic"),
    ("voce", rf"{W}jabuk|{W}banan|{W}naranc|{W}limun|{W}mandar|{W}klement|{W}krusk|{W}grozd|{W}bresk|{W}nektar|{W}marelic|{W}slj?iv|{W}trecnj|{W}tresnj|{W}visnj|{W}jagod|{W}malin|{W}borovnic|{W}kupin|{W}kivi|{W}kiwi|{W}ananas|{W}mango|{W}lubenic|{W}dinj|{W}grejp|{W}avokad|{W}smokv|{W}kaki{E}|{W}nar{E}|{W}sipak|{W}limet|{W}pomelo|{W}papaj|{W}kesten|{W}voc[ea]|{W}dunj|{W}rogac|{W}kokos{E}|{W}marakuj"),
    ("povrce", rf"{W}krumpir|{W}mrkv|{W}luk{E}|{W}cesnjak|{W}rajcic|{W}paradajz|{W}krastav|{W}paprik|{W}salat|{W}kupus|{W}zelj|{W}tikvic|{W}patlid|{W}brokul|{W}cvjetac|{W}karfiol|{W}spinat|{W}blitv|{W}poriluk|{W}celer|{W}persin|{W}rotkv|{W}cikl|{W}gljiv|{W}sampin|{W}bukov|{W}radic|{W}rukol|{W}matovil|{W}endiv|{W}kelj|{W}grasak|{W}mahun|{W}bundev|{W}buc[ae]|{W}tikv|{W}kukuruz|{W}batat|{W}hren |{W}sparog|{W}repa{E}|{W}povrc|{W}vlasac|{W}kopar|{W}bosiljak lon|{W}menta|{W}djumbir|{W}dumbir|{W}ingver|{W}koromac|{W}artic"),
]]
assert all(c in CAT_ID for c, _ in RULES)

# What a chain itself says (only some do), for products whose names decide nothing.
FIELD_HINT = [(c, re.compile(p)) for c, p in [
    ("psi", "hrana za ps|psi"), ("macke", "hrana za mac"), ("tijelo", "kozmet"), ("ciscenje", "sredstva za cis"), ("papir", "toaletn"),
    ("pivo", "pivo"), ("vino", "vino"), ("zestoka", "alkohol|zestok"), ("sokovi", "sokov|bezalk"), ("igracke", "igrack"), ("odjeca", "tekstil|odjec|obuc"),
    ("riba", "riba"), ("kruh", "^kruh"), ("peciva", "peciv|pekar"), ("salame", "suhomes|mesne prer|delikat"), ("meso", "svjeze meso|^meso"),
    ("voce", "^voce$"), ("povrce", "^povrce$"), ("mlijeko", "mlijecn"), ("skola", "papirn|skolsk"), ("duhan", "duhan|cigar"), ("tehnika", "elektr|tehni"),
]]


def fold(s):
    from match_products import fold as f
    return f(s)


def name_category(folded):
    for code, p in RULES:
        if p.search(folded):
            return code
    return None


def category(items):
    """Category code of a product from all its chains' names (majority; ties: the longer name's)."""
    votes = Counter()
    for it in items:
        n = fold(it.name).replace("_", " ") + " "
        c = name_category(n)
        if c is None and it.nbrand and len(it.nbrand) > 3:   # "Fini Mini goveđi okus" sold as brand + flavour
            c = name_category(fold(it.brand) + " " + n)
        if c:
            votes[c] += 1 + len(n) / 1000
    if votes:
        return max(votes.items(), key=lambda v: (v[1], v[0]))[0]
    for it in items:
        f = fold(it.category)
        for code, p in FIELD_HINT:
            if f and p.search(f):
                return code
    return None


# ---------------------------------------------------------------- the most readable name

JUNK = re.compile(r"\(\d+\)|\b\d+/1\b(?!\s*(kom|l|kg))|_[A-Z]{1,3}\b|[`*#~|]|\bZG\b|\bakcija\b|\bkorekt\b", re.I)
SHORTENED = re.compile(r"\b(?!d\b|o\b|m\b|dr\b|mr\b|st\b|sv\b|cca\b|br\b|tzv\b)[^\W\d_]{1,8}\.(?=\s|\S|$)", re.I)
GLUED = re.compile(r"[^\W\d_]{3,}\d|\d[^\W\d_]{4,}")


def best_name_item(items):
    """The item whose name a person would write: whole words, all the words others agree on."""
    if len(items) == 1:
        return items[0]
    starts = Counter()
    for it in items:
        for t in {t[:4] for t in it.name_tokens if len(t) >= 3}:
            starts[t] += 1
    n = len(items)

    def quality(it):
        name = it.name
        mine = {t[:4] for t in it.name_tokens if len(t) >= 3}
        agreed = sum(starts[t] - 1 for t in mine) / (n - 1)          # words other chains use too
        missing = sum(1 for t, c in starts.items() if c > n / 2 and t not in mine)
        odd = sum(1 for t in mine if starts[t] == 1 and n > 2)
        whole = sum(1 for t in it.name_tokens if len(t) >= 5)
        return (min(agreed, 5) - 1.2 * missing - 0.35 * odd + 0.15 * min(whole, 6)
                - 1.0 * len(SHORTENED.findall(name)) - 1.0 * len(JUNK.findall(name))
                - 0.5 * len(GLUED.findall(name)) - 0.02 * max(0, len(name) - 45)
                + (0.4 if re.search("[čćšžđČĆŠŽĐ]", name) else 0)
                - (0.3 if name.upper() == name else 0))
    return max(items, key=lambda it: (round(quality(it), 3), -it.id))


# ---------------------------------------------------------------- pack size and pieces in the pack

RE_PIECES = [re.compile(r"\b(\d{1,2})\s*[x×*]\s*\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|dl|cl|ml)\b"),
             re.compile(r"\b\d+(?:[.,]\d+)?\s*(?:kg|gr|g|l|dl|cl|ml)\s*[x×*]\s*(\d{1,2})\b"),
             re.compile(r"\b(\d{1,2})\s*-?\s*(?:pack|pak|pck)\b"),
             re.compile(r"\b(\d{1,2})\s*/\s*1\b(?=.*\d\s*(?:g|ml|l|kg)\b)")]
SINGLE = re.compile(r"(?<![\d.])(\d+(?:[.,]\d+)?)\s*(kg|gr|g|l|dl|cl|ml)\b")
TO_BASE = {"kg": 1000, "gr": 1, "g": 1, "l": 1000, "dl": 100, "cl": 10, "ml": 1}


def close(a, b, tol=0.03):
    return abs(a - b) <= tol * max(a, b)


def pack_size(items):
    """(weighed, size, pieces): what most chains say. pieces = 5 for 5x75 g, 1 when not a multipack."""
    n = len(items)
    weighed = sum(1 for it in items if it.weighed) * 2 > n
    groups = []                      # [kind, amount, votes]
    for it in items:
        if it.size:
            k, v = it.size
            k = "ml" if k == "ml" else k
            for g in groups:
                if {g[0], k} <= {"g", "ml"} and close(g[1], v, 0.015) or g[0] == k and close(g[1], v, 0.015):
                    g[2] += 1
                    break
            else:
                groups.append([k, v, 1])
    pieces, single = Counter(), Counter()
    for it in items:
        s = fold(it.name).replace(",", ".")
        for i, p in enumerate(RE_PIECES):
            m = p.search(s)
            if m and 2 <= int(m.group(1)) <= 48:
                pieces[int(m.group(1))] += 1
                if i in (0, 1):
                    m2 = SINGLE.search(s[m.start():])
                    if m2:
                        single[round(float(m2.group(1)) * TO_BASE[m2.group(2)], 2)] += 1
                break
    if weighed or not groups:
        return weighed, None, 1
    kind, amount, _ = max(groups, key=lambda g: (g[2], g[1]))
    if not pieces or kind == "kom":
        return False, (kind, amount), 1
    count, votes = pieces.most_common(1)[0]
    one = single.most_common(1)[0][0] if single else None
    if one:
        if close(amount, one):               # most chains wrote only the size of one piece
            if votes * 3 < n:
                return False, (kind, amount), 1
            amount = one * count
        elif not close(amount, one * count):
            return False, (kind, amount), 1
        return False, (kind, amount), count
    # "5 pack" with no size of one piece: the size is the whole pack only if some chain wrote it bigger
    bigger = [g for g in groups if close(g[1], amount * count)]
    smaller = [g for g in groups if close(g[1] * count, amount)]
    if bigger:
        return False, (kind, amount * count), count
    if smaller:
        return False, (kind, amount), count
    return False, (kind, amount), 1


# ---------------------------------------------------------------- one product seen by all its chains

def merged(items):
    """(item, pieces): one Item standing for the product: the best name, the size most chains give."""
    rep = copy.copy(best_name_item(items))
    weighed, size, pieces = pack_size(items)
    rep.weighed, rep.size = weighed, size if size else (rep.size if not weighed else None)
    if len(items) > 1:
        brands = Counter(it.nbrand for it in items if it.nbrand)
        if brands:
            top = brands.most_common(1)[0][0]
            src = next(it for it in items if it.nbrand == top)
            rep.nbrand, rep.brand = top, src.brand
        rep.btok = frozenset().union(*(it.btok for it in items))
        rep.private = sum(1 for it in items if it.private) * 2 > len(items)
    return rep, pieces


# ---------------------------------------------------------------- the same thing in another pack

PACK_WORDS = {"pack", "pak", "multipack", "gratis", "promo", "akcija", "vece", "pakiranje", "novo", "xxl", "maxi",
              "boca", "limenka", "lim", "staklo", "pet", "can", "kutija", "karton", "vrecica", "doypack", "dispenzer", "refill"}


def family_key(it):
    """What is left of a name without brand, size and pieces: equal for "Noodles goveđi 75 g" and "... 5x75 g"."""
    words = tuple(sorted({t[:5] for t in it.tokens if t not in PACK_WORDS and len(t) >= 2}))
    nums = tuple(sorted(x for x in it.nums if not x.startswith("c") and x != "1"))
    return (words, nums) if words else None


def families(reps, items_of, max_ratio=40):
    """{product key: family key} for products that exist in 2+ pack sizes.

    A chain that sells both and writes both the same way, apart from the size, is a witness for
    them; a chain that sells both and writes them differently is a witness against. Names that a
    chain uses for two products of the same size (it left the flavour out) count for nothing."""
    size = {k: r.size for k, r in reps.items() if r.size and not r.weighed}
    buckets = defaultdict(set)
    for k in size:
        for it in items_of[k]:
            fk = family_key(it)
            if fk:
                buckets[(it.chain, it.nbrand, fk)].add(k)
    chains = {k: {it.chain for it in items_of[k]} for k in size}
    votes = Counter()
    for (chain, brand, fk), ks in buckets.items():
        if not 2 <= len(ks) <= 12:
            continue
        ks = sorted(ks, key=lambda k: (size[k], str(k)))
        if any(size[a][0] == size[b][0] and close(size[a][1], size[b][1]) for a, b in zip(ks, ks[1:])):
            continue
        for i, a in enumerate(ks):
            for b in ks[i + 1:]:
                (ka, va), (kb, vb) = size[a], size[b]
                if ka == kb and 1.03 < max(va, vb) / min(va, vb) <= max_ratio:
                    votes[(a, b)] += 1 if len(fk[0]) > 1 or brand else 0.5
    parent = {}

    def root(x):
        while parent.get(x, x) != x:
            x = parent[x]
        return x
    group = {}
    for (a, b), yes in sorted(votes.items(), key=lambda v: (-v[1], str(v[0]))):
        common = len(chains[a] & chains[b])
        if yes < 1 or yes * 2.5 < common:
            continue
        ra, rb = root(a), root(b)
        if ra == rb:
            continue
        ga, gb = group.get(ra, [ra]), group.get(rb, [rb])
        # Two members of one size would mean the flavours have run together: do not join.
        if any(size[x][0] == size[y][0] and close(size[x][1], size[y][1]) for x in ga for y in gb):
            continue
        if len(ga) + len(gb) > 10:
            continue
        parent[rb] = ra
        group[ra] = ga + gb
        group.pop(rb, None)
    return {k: min(g, key=str) if isinstance(g[0], str) else min(g) for g in group.values() for k in g if len(g) > 1}
