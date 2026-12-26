"""What the 26 chains together say about a product: a readable name, its category, and which
products are the same thing in another pack ("noodles 75 g" and "noodles 5x75 g").

Every chain writes its own, often shortened, name. One name alone is a weak witness; all of them
together are a good one. Everything here works on match_products.Item objects and needs no database.
"""
import copy
import re
from collections import Counter, defaultdict
from functools import lru_cache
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
    (45, "Osnovne namirnice", "gotova-jela", "Gotova jela i sendviči"),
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
    (136, "Zdravlje", "vitamini", "Vitamini i dodaci prehrani"), (137, "Zdravlje", "ljekarna", "Flasteri i kućna ljekarna"),
    (140, "Ostalo", "skola", "Škola i ured"), (141, "Ostalo", "igracke", "Igračke i ukrasi"),
    (142, "Ostalo", "odjeca", "Odjeća i obuća"), (143, "Ostalo", "alat", "Alat, auto i vrt"),
    (144, "Ostalo", "tehnika", "Tehnika"), (145, "Ostalo", "duhan", "Duhan"),
    (146, "Ostalo", "casopisi", "Novine, časopisi i knjige"), (147, "Ostalo", "vrt", "Vrt i cvijeće"),
    (148, "Ostalo", "dom", "Za dom"), (149, "Ostalo", "vatromet", "Vatromet i zabava"),
    (150, "Ostalo", "pokloni", "Poklon paketi"), (151, "Ostalo", "bonovi", "Bonovi za mobitel"),
]
CAT_ID = {code: i for i, _, code, _ in CATEGORIES}
CAT_CODE = {i: code for i, _, code, _ in CATEGORIES}

# Rules on the folded name (lowercase, no č/ć/š/ž/đ). Three lists, tried one after the other:
#   FIRST  things that only look like food ("mlijeko za tijelo", "hrana za mačke piletina") and
#          phrases that mean something else than their words ("riža na mlijeku"): the first rule wins.
#   FORMS  what the thing is ("juha", "sok", "tacna"): the word that comes first in the name wins,
#          so "kruh lovački" is bread and "keks čokolada" a biscuit. Words after "za" or "s" do not count.
#   PLAIN  raw foods and brands, only when no form was named: fruit, vegetables, meat, nuts, spices.
#          They are also flavours, patterns and colours, so names with centimetres and the like are left out.
# Each line: category, alternatives separated by "|", and what must not be in the name. Every
# alternative starts at the start of a word, or anywhere when it begins with "~". "_" is a word's end.
# Found by reading what a shopper sees first in every category; tried before all other lists.
SEEN = [
    ("igracke", r"ruk[a-z.]* za pliv|(rukavi|rukavici|rukavice) (minnie|mickey|fruitastic|astro|spider)|umjetn[a-z]* (gran|cvij|bor_|vijen)|(grancic|grana|cvijet|vijenac|buket)[a-z]* .*umjetn"),
    ("vatromet", r"rodendan[a-z]* kap[ea]_"),
    ("skola", r"(deli|maped|milan|faber|pelikan|connect|optimum) gumic"),
    ("ciscenje", r"rukavice (semperit|sempertip)"),
    ("psi", r"hrana (za )?ps[ei]_|poslastica za pse"),
    ("macke", r"hrana (za )?mack"),
    ("pokloni", r"(poklon|prigodni) (.* )?paket|pokl?[a-z.]* pak"),
    ("maslac", r"namaz (margo|rama|omegol)|margo_"),
    ("kava", r"kava gloria|gloria (mlj|kava)"),
    ("grickalice", r"flips|kreker(?! vk)|brusc?het|bake rolls|cipi_? cips|kviki|elephant|~trajno slano|bigsters|goldfish", "lino baby|papig|hrck|zamor|kunic|poklon"),
    ("sladoled", r"slad[a-z.]* ledo|ledo slad|(torta|sladoledn)[a-z]* .*ledo|ledo torta"),
    ("tjestenina", r"ribana kas|marodi"),
    ("jogurt", r"yoshake|kefir|jog[a-z.]* .*(sensia|lgg|dukat|vindij)"),
    ("mlijeko", r"(napitak|napit|mlijecni|shake)[a-z]* .*(protein|kolagen|shake|gelat|vanil).*(bregov|vindij|dukat|parmalat|stay strong)|gelat da|mlij[a-z]* .*cok.* dukat|kolagen drink"),
    ("deserti", r"protein snack|cheesecake krem"),
    ("sir", r"sir ribani|~sir ribani"),
    ("vino", r"freixenet|pjenus"),
    ("zestoka", r"rumba_|prima brand|rum_ badel|badel (rum|coffe)|pelinkovac", "cas[ae]_ za|bombon|cokol"),
    ("sokovi", r"vindi cockt|(rauch|fructal) .*(isoton|izoton|elektrol)"),
    ("pivo", r"radler|pivo_ .*isoton"),
    ("cokolada", r"rum plocic|eurocrem|bombonjer|bananko|cokoladic|zivotinjsko car", "namaz"),
    ("bomboni", r"lokum|lizaljka"),
    ("orasasti", r"smokvenjak|bucin[ae]? (kostic|golic)|golic[ae]_|badem[a-z]* (nps|jezg|list|pec|prz)|brusnic[a-z]* suh|djumb[a-z]* list|dumbir list|~yummy .*mix|~mix yummy|suho groz|susen[a-z]* (voc|mang|anan)|(sljiv|marelic|smokv|brusnic|grozd|jabuk|banan|mango|ananas|papaj|visnj|tresnj|kokos)[a-z]* .*(susen|suh[aeio]_|kandir|dehidr)|sljiv[a-z]* bez kost", "caj|musli|muesli|zob|cokol|kasic|kobas|muslin|losion|sampon|gel_|namaz|krema|ulje_|sir_|ledo|svjez"),
    ("konzerve", r"(salata vocna|vocna salata|vocni koktel) .*valfr|kisel[a-z]* (zelj|kup|rep)|cikl[ae]_ .*\d{3} ?g|pink (dumbir|djumbir)|lucic[ae]_ kapul"),
    ("smrznuto-povrce", r"(grasak|mahun|spinat|mrkv|brokul|mix|bukovac|povrc|mijesano)[a-z]* .*(frozy|_sm_|brzo (i|&)? ?fino|bakina kuh)|frozy|(brzo (i|&)? ?fino|dukat) .*(grasak|mahun)|(grasak|mahun)[a-z]* .*dukat|kesten pire|cvjetaca .*ledo|(povrc|mjesavin)[a-z]* .*ledo|(spinat|grasak|brokul)[a-z]* .*plant", "puding|umak|juha|rizot|osl|kozic|lignj|srdel|papalin|rib|bakalar|skamp|strukl|nugget"),
    ("smrznuta-jela", r"falafel|ledolet|ledo .*odrez|odrez[a-z]* .*ledo|(lasagn|lazanj)[a-z]* .*(ledo|bolo)|claretti", "rib|osl|lignj|barilla"),
    ("riba", r"stapic[a-z]* rib|riblj[a-z]* stap|bodecnjak|medaljoni rib|kolut[a-z]* lignj|lignj"),
    ("riblje-konzerve", r"(tun|skus|losos|rib|srdel|haring|pastrv|incun|sardin)[a-z]* .*(_ulj[ue]|umak|umaku|povrc)|kfj_|eva_ .*(tun|skus|srdel|rib|sardin)|franz josef", "sendvic|pastet|ledo|smrz|panir|juha|svjez|namaz|fant_|vegeta|tjesten|rizot|sushi|macke|mack|whisk|felix|kitek|frisk"),
    ("salame", r"kulen[a-z]* (cvijet|seka)|sunkic|(pil|pur)[a-z.]* prs[a-z]* .*(_100 ?g|ovitk|narez)|sendvic[a-z]* (sal|nar)|(sal[a-z]*|narezak) sendvic"),
    ("kobasice", r"delko"),
    ("pastete", r"hase_|paprikas[a-z]* .*(gavril|carnex|podrav)|paprikas gavri", "fant|zacin|vegeta|juha"),
    ("umaci", r"kecap|ketchup", "cips|skus|sardin|grah|hrenov"),
    ("gotova-jela", r"grah (s|sa)_ |grah_ .*(kobas|slanin|hamburg|rebr)|grah posni|ragu_|paprik[ae] punj[a-z]* .*carnex|okrug[a-z]* mesn"),
    ("vitamini", r"proteini\.?_?si|whey|kreatin|creatin|polleo"),
    ("juhe", r"(juh[ae]|kock[ae]) .*(gov|kokos|povrt|goved)[a-z]* .*(podrav|kock|retro)|(gov|kokos|povrt)[a-z]* (juha )?kock"),
    ("kruh", r"tortil[jl][a-z]* wrap|dvopek|toast (s_|cl|int|am|sup|san)"),
    ("riza", r"nori_|gris okrug_ x|(mjesavina mahunark|mahun zitar)"),
    ("pahuljice", r"nesquik .*(zit|lopt)|muesli|musli|zitn[a-z]* (skolj|lopt|pahu|jast)|hrskav[a-z]* jastuc"),
    ("keksi", r"keks[a-z]* (milka|prekras|nutella|hydrox)|prekrasni|lilastix|vafl?_|krem stapic|b ?-? ?ready|nutella bisc|bozicnjac|cajno pec|rolada mini|rolad[a-z]* .*balconi|zvjezdice .*fanola", "sladol|slad_|kalup"),
    ("djecja-hrana", r"keksolino|cokolino|frutolino|grisolino|medolino|kas[ae] voc[a-z]* .*plant|pouch .*plant|plant .*pouch"),
    ("brasno", r"nadjev_|(kukuruzn|psenicn)[a-z]* (krupic|zdrob|griz)|gris_? inst|instant[a-z]* gris|rogac[a-z]* mlj|mljev[a-z]* rogac|dolcela|kore za kol|boj[ae] za (kol|tort)|(ukrasn|dekor)[a-z]* .*oetker|(muffin|ustip|kremsnit|brownie)[a-z]* .*(podravk|oetker)", "sladol"),
    ("zacini", r"~air ?fryer .*(maggi|pilet|sir)|maggi air|zacin .*air ?fr|muskatn[a-z]* or"),
    ("peciva", r"pecivo_? .*(zemlj|mlinar)|zemlj[ae]_ .*(kom|don don|pak)"),
    ("vrt", r"plantella"),
    ("igracke", r"igracka_|igr\. |boz[.] ?pik|zabavna korn"),
    ("skola", r"korekt[a-z]* .*(trac|optima|fornax|bocic)|gumica voc|boj[ae] drven|blok za crt"),
    ("kuhinja", r"ulozak za hlad|sjekac povrc|~kosti za vis"),
    ("lice", r"ruz_ (sa|za us)"),
    ("riza", r"riza .*blazinic"),
    ("kosa", r"annyer|briljantin|herbal essenc|ulje za kosu|boja za kosu"),
    ("brijanje", r"brijanj|brijac|gillet"),
    ("ulosci", r"ulosci (natur|alw|libr|caref|hig|viol)|(naturella|always|libresse|carefree)_? "),
    ("posude", r"somat|det[a-z.]* .*(carli|likvi|jar_|pur_|vio_|frosch|_sud)|carli|likvi|jar_|~za sud[eao]?_"),
    ("rublje", r"omeksiv|~maramic[a-z]* .*upij|nila_|kapsul[a-z]* .*pranj"),
    ("ciscenje", r"super jon|osvjezivac"),
    ("ljekarna", r"off!? los|- ?off"),
    ("papir", r"(rucnic?|rucnik)[a-z]* .*(palom|violet|perfex|zewa|papirn|sl\.?_)|toalet[a-z]* pap|pap[a-z]* toalet|jumbo rucn"),
    ("duhan", r"(evo|terea|heets|neo|veo) .*stick|(evo|terea|neo|veo) .*(silver|gold|click)|sticks? (za )?(iqos|glo)"),
]

# Found by reading real names: tried before everything else, because a later rule would go by a
# word that means something else here ("KORE ZA BAKLAVU RAMA" is no margarine).
ODD = [
    ("casopisi", r"la voce|bibin carob|bojank"),
    ("jogurt", r"danonino"),
    ("igracke", r"bazen_|bazen |intex_|madrac (mrez|raz|jag|slad|int)"),
    ("riba", r"krakov"),
    ("psi", r"zvakalic|vk dental"),
    ("ciscenje", r"wc ?-?net_"),
    ("alat", r"wd-?40|tus crijev|crijev[oa]_ (za )?tus|sjenilo za aut"),
    ("lice", r"tus za oci"),
    ("konzerve", r"krastav[a-z]* felix|(vrganj|lisicark|gljiv)[a-z]* .*sus|sus[a-z]* (vrg|lisic|gljiv)|kimchi_(?!.*(nood|juh|rezan))"),
    ("djecja-hrana", r"zobelino|rizolino"),
    ("vrhnje", r"hole_ (za|pri)|hole prip"),
    ("igracke", r"lego_|play.?doh|barbie|hot wheels|suskalic|cloudz|playmobil|kuglic[a-z]* .*(bozic|bor_|za bor)|bozic[a-z]* .*kuglic|kuglice (bij|srebr|zlat|crv|plast|roz|plav|zel|mat_|sjaj|\d)|puhalic", r"bombon|cokol|keks|jaje_|~\d ?g_"),
    ("duhan", r"~(ice|berry|mint|melon|tobacco|mango|watermelon|menthol|cherry).* (6|9|10|14|16|18|20) ?mg_|kiwi go|levia_|filter omot|omotnic[ae]_ (filt|gizeh|korona)|papiric[ai]_|ocb_|gizeh|cigaretn"),
    ("alat", r"wunder ?-? ?baum|little (joe|joya|dog)|~miris[a-z]* bor|areon|my shaldan|unut[a-z.]* ?gum|zracnic|~\d{3}/\d\d ?-?z?r ?\d\d|ulj[ea]_ .*(motor|dvotakt|lanac|mjenj|hidraul|~\dw)|~\d+w-?\d0_|zatvarac pojas|plovak|skar[ae]_ vrt"),
    ("macke", r"tomi cat|hobby cat|poesie|posud[ae]_ za mac"),
    ("psi", r"tomi (mp|sh|hran|dog)|hobby dog|super paw|artu_|simba_ .*\d ?g|one (mini|sm|dual|adult|junior|small)|poslastic[a-z]* .*(dog|stick|treat|beef|kony|_ps[ei]_|dent|bone)|hp ultra", "mack|cat_|vk_|zec|pti|papig|zamor|glod"),
    ("djecja-hrana", r"nutrino|gerb(er)?_ .*(\d ?g|natur|pire)|vocni pire|zamjensk[a-z]* mlij|desert nestle baby", "cvij|cm_"),
    ("rublje", r"~\d ?(pranj|wl_|pr_)|upijan[a-z]* boj|stirk|cekina_", "perilic|noz"),
    ("ciscenje", r"maramic[a-z]* .*(cisc|domest|podov|povrs)|brisac[a-z]* pod|(krpa|spuzv|ulozak) .*brisac|brait|glade_|air ?wick|ambi ?pur|febreze", "nosnic|lic[ea]_|auto|miris za auto"),
    ("kosa", r"annyer (comp|col|per|sam|mask)|color lotion|magic ret"),
    ("tijelo", r"zorina|z mast_|titania|boreal|krem[a-z]* melem|melem (krem|men|vit|hyd|kids)|olival(?!.*(ulje_|sol_))", "deo_|usne|usta|zub"),
    ("odjeca", r"stopalic"),
    ("kuhinja", r"(masin|stroj|sprav|bat_|bat|pincet|satar|tucak|dask|vilic|hvatalj|termom)[a-z]* .*(mljev|za|rezanj|okretanj)[a-z]* (mes|biftek)|cjedac|gnjecil|guljac|servis_|modl[ae]_|pekac s_|turska peka|peka_ \d|kist[a-z]* za kol|set (ocat|ulj|sol)|sol i papar|boc[a-z]* (za )?(ulj|ocat)|stapic[a-z]* (za razn|bio|bamb|drv|kines)|bamb[a-z]* stap|cackalic|lopatic[ae]_ (za )?(okret|rost|kol|tort|palac|silik|najl|kuh)|kosaric[ae]_ za (voc|kruh)", "mlin"),
    ("smrznuta-jela", r"kor[ae]_ za|listov[a-z]+ za (pit|sav|bak)|ledolette|krumpir[a-z]* kroket"),
    ("smrznuto-povrce", r"spinat[a-z]* briket"),
    ("brasno", r"brasn[a-z.]* (graham|psen|glat|ostr|bij|polub|tip|t_|t-|kuk|raz|int|pir|helj|kokos|zob|riz|badem|nam)|mjes[a-z.]* za ([a-z]+ )?(kruh|peciv|pizz|kolac|tort)|smjes[ae]_ za (am|pal|kol|tort|muff|kruh|pec)|slag (pjena|krem)|~(jestiv|secern)[a-z]* (boj|dek|perl|lept|cvj)|dekor .*(perl|soft|krist)|prehramb[a-z]* boj"),
    ("zacini", r"dodatak (jel|za (jel|juh|cob|gul|riblj))|zacinsk[a-z]* (smj|mjes)|fant_ |vegeta_|przeni luk|mix zacin", "sampon|juha_"),
    ("orasasti", r"(mjesavin|mix)[a-z]* .*(orah|orasc|orasast)|(natura|vedrini|marjan)[a-z ]* mix|mix[a-z ]* (\d+ ?gr? )?(natura|vedrini|marjan)|kikirik[a-z]* .*(vrhnj|luk|cili|bbq|barbec|wasab)|mogyi (prot|mix|kik)|datulj", "sir_|jogurt|krem"),
    ("sokovi", r"cevitan|cedevit|entelvit|napit_|traubisod", "slad|bombon|~e-bon"),
    ("jogurt", r"fortia|jog[a-z.]* soj|soj[a-z]* jog", "vitamin"),
    ("mlijeko", r"mlijeko u prahu|kondenz[a-z]* mlij|mlij[a-z.]* .*kondenz"),
    ("kava", r"anama|bjelilo|kavovin|kneipp?_ (franck|kav)", "rublj|ves"),
    ("slatki-namazi", r"dalfour|namaz[a-z]* (voc|ljes|lino|kak|cok|badem|nugat)|vocni namaz|nocciol|~duo krem"),
    ("umaci", r"thomy|hellman|dress?ing|(rajc|paradajz)[a-z.]* (sjeck|pasir|pel|usit|konc)|(sjeck|pasir|pel|usit)[a-z.]* (rajc|parad)", "bio_ mask|sus"),
    ("konzerve", r"tartuf[ai]?_ (crni|bij|mlj|i_|ljet|sjec|u_)|carpac[a-z]* .*tartuf|bianchet|kisela repa|cikla (sal|kuh|rez)|salata (od )?cikl|(lucic|kapulic|lukovic)[a-z]* u |~jalapen[a-z]* .*\d ?gr?_|sushi (dumb|gin)", "cips|umak|ketch|kecap|flips|sir_|tortil|kreker"),
    ("cokolada", r"milky ?way|schofrul|hauswirth|bingo kak|praline_", r"sladol|slad_|slad\."),
    ("keksi", r"munchmal|kiflic[ae]_ (petra|vanil|kokos|cok|ljes|orah)|(petra|kokos|vanil)[a-z]* kiflic|(medeno|slatko) srce|vanilic[ae]_|milka keks|vjencic[a-z]* .*\d ?gr?_|kornet[ia]_ (za sl|\d+ ?g)"),
    ("peciva", r"tulumb|breskvic|kajzeric|marlenka"),
    ("bomboni", r"hitsch|slatkis|vidal_|trolli"),
    ("vino", r"desertno vin|prosper"),
    ("zestoka", r"malibu|coq_|vermout|(cocktail|koktel)[a-z]*_", "hren|kobas|kozic|skamp|voc|umak|salat|cas[ae]|mjeric|shaker|stapic|pilet|set_|kreker|mask|trajnic|rajc"),
    ("tjestenina", r"pasta zara"),
    ("brijanje", r"oneblade|~after shave"),
    ("sir", r"leerdam|danish white"),
    ("riblje-konzerve", r"kavijar", "tijelo|lice|krem"),
    ("riba", r"krak[a-z]+ .*(hobot|lignj|pek[ua]|salat)|stapic[a-z]* rak|surimi|papalin|lokard"),
    ("riza", r"riz[ae]_ (za )?sushi"),
    ("salame", r"hamburger[a-z]* (rol|slan|dim|suh|vac|cij|pik|kg_|gavr|vindon|narez)|sudzuk|(mix|trio|pjat)[a-z ]* \d+ ?g pivac"),
    ("gotova-jela", r"salata (od )?(hobot|pilet|goma|argeta)|argeta salat|wakam|~s kobas[a-z]* .*(grah|leca)|grah (s|sa) (kob|gavr|slan|sunk)|tortil[jl][ae]_ (cili|chil|s_ |sa_ )"),
    ("grickalice", r"(przen|slan|pecen)[a-z]* .*kukuruz|kukuruz (przen|slan|pecen)|taco shel|croco puff"),
    ("ljekarna", r"konjsk[a-z]* bal|balzam konj|reum|glukozam|djecja mast|neopit|prv[au] pomoc"),
    ("skola", r"pisi ?[-/ ]? ?brisi|pribadac|kajdank|kutomjer|rotring|milan_ (gum|guma)|gumic[ae]_ milan|toner_|tinta_ (hp|can|eps|bro)|fimo_|signir|textmark"),
]

# What is left when no other rule fits: things that are not food, by words that are clear only then.
LAST = [
    ("ciscenje", r"osvjez|odmasc|chantecl"),
    ("duhan", r"relx|wiip|vape_ (?!tabl)|filtr?i .*(slim|reg)"),
    ("gotova-jela", r"bowl_"),
    ("caj", r"matcha"),
    ("umaci", r"zakusk|malidan"),
    ("ljekarna", r"masaz[a-z]* gel|termofor|test_ (trud|cov)"),
    ("tehnika", r"~(gorenje|tefal|vivax|koncar|iskra|beko|grundig|xiaomi|samsung|denver|panasonic|hendi|karcher|hama|speedlink|muse)_|pecnic|stednjak|napa_|perilic|zamrziv|radijator|parna post|robot kuh|kuhinjsk[a-z]* rob|ovlaziv|power ?bank|projektor|telefon|mikrofon|smart ?watch|daljinsk|ledomat|kalorifer|filter .*usisav|dvd_|gsm_|iphone|karaoke"),
    ("vrt", r"gran[ae]_|grancic|pik_|anemon|ranonkul|gipsofil|durdic|ljiljan|dalia_|frezij|cosmos|amarant|delfin[ij]+um|crocus|lizijant|asparag|narcis|alium|anth?urium|kukurijek|eukalipt|phalaen|paprat|fuchsia|sinning|umjetn[a-z.]+ drv|kalancho|kaktus|suncokret \d+ ?cm|gerber|zelenil|~mix fi_? ?\d|~[a-z] fi_? ?\d\d_|poljevac|rasad|biljk|ruza|amarilis|poisent|tulipan|list_ aloc"),
    ("casopisi", r"upoznaj filoz|nation[a-z]* geogr|vjesnik|~zeitung|bild_|specijal_|kuharic|prica_|price_ za|bajk|radna biljez|kralj lavova|bambi_|dumbo|pinokio|pepeljug|trnoruzic|zlatokos|snjezno kralj|101 dalm|lilo i|alisa_|lisica i|dama i skit|carobnjak|potraga za nem|tri prasc|princeza i|sudbine|zagor_|spletke i|putovanja|ucimo_|naucimo|minecraft, uc|la voce|horoskop|roman_"),
    ("igracke", r"slicic|kuglic|revell|maketa|meccano|lena_|jaslic|bozicn|uskrsnj|puska|svemirsk|iggy|thomas|kart[ae]_ (uno|igr|bris|mad|poker|za pok|za rem|snap|trefl|phase|bela|piat)|uno_|album_|figur|narukvic|privjes|~kineti[ck]|nerf|pokemon|paw patrol|peppa|~maska_ |maske?_|krink|perik|loptic|romobil|autic|auto_|r/?c_|vozil|helikopt|brod_|tech deck|tamagot|squish|rubik|fisher|dreameez|gabby|gdh|piratix|~za (igru|izradu|modelir|bojanj)|peraj|bazen|camac|vesla_|intex|krena_|frizbi|badminton|tenis|pikado|hula|trampolin|ljuljack|tricikl|guralic|vlak_|domino|sah_|surfer|balon|naoc[a-z]* (boz|part|flu)|spider|batman|mickey|minnie|stitch|frozen|unicorn|jednorog|medo_|psic|masa za mod|beanie|squishmall|slime|slimy|cute club|crazart|canal toys|lepez|igrac|gnom_|zvijezda_ (zl|sr|dek)|orasar|piroska|pinjat|lampic|fontan|perle_|nakit|mozaik|tatto|drvce|vjencic|sank[ae]_|kliker|gitar|truba_|bubanj|fidget|formul|robot_"),
    ("odjeca", r"maj[ae]_|bluz|prsluk|suknj|tunik|klomp|bokser|kupac[ie]_|kabanic|body_|trener|dolcevi|odijel|kracic|sako_|kozul|dres_|potkos|ponco|pareo|bikini|ogrlic|nausnic|prsten_|lancic|obuc|~navijac|kozna|~\d\d den_|rukav|naocal|kisobr|bedz|mar[.]? ?zen|zimsk[a-z]* set|donji dio|gornji dio|zensk|musk[ae]_|muski_|pantal|leilieve"),
    ("skola", r"spojnic|pisank[ae]_ [a-d]_|lipa mill|informativk|gumic[ae]_|roler_|pilot_|~eurocom|optima_|staedtler|pentel|faber|mapa_|toner|tint[ae]_|cartridge|sablon|obrazac|etiket|spiral|busac|klamer|planer_|kalendar|rokovnik|pernic|crtanj|pisanj|topmodel|paleta za boj|matemat|registr"),
    ("kuhinja", r"sit[oa]_|tepsij|krigl|posluzavnik|gemist|cokan[jc]|soljenic|mjeric|mjerilic|bocun|karaf|oval_|~za caj_|filter .*(caj|brit|voc|bocu)|brita|nozic|bat za|kotacic za tij|~pecat za kol|set za (posl|otv|serv|kraf)|mjerac vrem|sjeckalic|pumpic[ae]_ za slag|nastavak za izl|lim_ za pec|boca_ |piknik|jelo servis|tanj[.]|tanjuric|wok|rost[a-z]* set|kalup|termo |cep_"),
    ("dom", r"stolnj|jastuc|plah[.t]|stip[ae]lj|podlog|stoper|~zaustav[a-z]* vrat|drsk[ae]_|stap_ |kolic[a-z]* za kup|banjic|bacv|kantic|kvacic|zakack|krevet|kofer|kovceg|poplun|madrac|nadmadr|lantern|etazer|pepeljar|kosaric|organizator|spremnik|kutij|kasic[ae]_|vitrin|regal|ormar|fotelj|tabure|klup[ae]_|posteljn|tapet|slika_|okvir|sat_|tkanin|vrpc|lastik|igl[ae]_|siva[ck]|zihernad|ziheric|konac|gumb|kopc|patent|zastit[ae]_|freeon|ormaric|polic|kibla|kist_|metl|lopatic|umetak|mrez|dozator|difuz|stolic|kahlic|figura dek|svij[ce]c|kugl[ae]_|dekor|ukras|torbic|kljucev"),
    ("alat", r"duct tape|buzir|led_ (?!\d)|flax|flaks|~nit_? za (kos|trim)|najlonsk|patron[ae]|vezic[ae]_|cerad|lanc[ia]_|gum[ae]_|odled|brtv|poliuret|pur_|imbus|nasadn|gedor|plinsk|kartus|osigurac|start kabl|sonax|armor all|stp_|skidac|muholov|ljepljiv[a-z]* plo|ceresit|jupol|rezn[ae]_|kljuc|selne|obujmic|ispitiv|matic[ae]_|tipl|sabljark|dlijet|spahtl|gleter|trlja|kutnik|frabo|libel|razdjelnik|razvodnik|sjekir|bitov|prekidac|akumulat|ventil|slavin|odvod|sifon|mjesalic|mijesalic|cijev|nastavak|ulozak|lamp|kock[ae]_ .*potpal|potpal|~odstranjiv|~odcep|zaj[mt]|ploc[ae]_|panel|auto|~protiv (pu|mis|in|ko|str|zm)|~rastjer|zuru?ka|disk_|valjk|spag|uze_|kaciga|kanistar|pajser|~regulator|hvatac|brus|pil[aeu]_|alat|lokot|bravic|zavrtnj|kuk[ae]_|vijc|kotac"),
    ("vitamini", r"immun|magnezij|protein|vitamin|creatin|bcaa|omega"),
    ("tijelo", r"pincet|turpij|raspic|manikur|pedikur|skaric|kamen za|kozmeti|toalet[a-z]* torb|gel_|krem[ae]_|balzam|losion|melem"),
    ("vrhnje", r"pripravak za (slag|kuh)|hopla|vegetalc"),
    ("salame", r"hamburger|dimljen|narez"),
    ("juhe", r"pire_|crouton"),
]

FIRST = [
    ("vrt", r"sjeme_ [a-z]"),
    ("grickalice", r"tortil[jl][a-z]* ?cips|cips tortil[jl]"),
    ("secer", r"sol_ (mor|sit|kuh|kam|him|krup|jod)|(mor|kuh|him)[a-z.]* sol_", "peciv|deterdz|_sude|_med_|tus_|sapun|cips|kreker|maslac|badem|kikir|cokol|losion|sampon|past[ae]|kupk|piling|stapic|orasc|tablet|perilic"),
    ("povrce", r"rajcic[a-z]* slj"),
    ("meso", r"svinj[a-z.]* koz"),
    ("kuhinja", r"salic[ae]_"),
    ("igracke", r"led pahulj|snjezn[a-z]* pahulj|pahulj[a-z]* (led|ukras|dekor|za bor|svijetl)|kuglic[a-z]* za bor|carobn[a-z]* stapic"),
    ("cokolada", r"advent[a-z.]* ?kal"),
    ("jaja", r"jaj[ae] .*(razred|podn|kavez|kavezn|svj|uzgoj|klas|_(m|l|xl)_|(6|10|12|15|18|20|30)[/ ]?1|(10|12|15|20|30) ?kom)|^ *jaja *$|svj[a-z.]* jaj|prepelic[a-z]* jaj|jaj[ae] prepel", "tijest|tje_|tjest|rezanc|krpic|majon|cokol|_set_|deko|boj[aiu]|saren|ukras|vezic|pisan|usk|oslik|tub[aeiu]|stirop|plasti|_pvc|drven|figur|igrac|posud|_caj|desert|quark|za bojan|farb|vafel|keks|kolac|biskvit|obuci|folij|termo"),
    ("tjestenina", r"tijest[oa] (rez|fil|sirok|usk|za juh|s ?mrk)|tje_ .*jaj|cetina .*br[. ]?[0-9]"),
    ("posude", r"^jar_|jar .*(plat|kaps|tabl|extra)|deterd[a-z]+ .*jar_"),
    ("zestoka", r"vodka|votka", "bomb|caka|casa|cas[ae]"),
    ("grickalice", r"tortill?j?a chips"),
    ("alat", r"sol za cest|sol za posip"),
    ("papir", r"^maram", "naocal|unutras|autom|stakl"),
    ("pivo", r"pivo_", "casa|cas[ae]_|krigl|otvarac|hladn|za pivo|uz pivo|umak|cips|kikir|sampon|kobas|nosilj"),
    ("smrznuta-jela", r"pizz[ae]_|gyoz", "brasn|umak|kut|kalup|noz|tijest|plad|tanj|zacin|cips|sir_|mjesav|rolic|kolut|krek|stap|skar|kist|rezac|origan|pelat|pasat"),
    ("brasno", r"kesten[a-z]* pire|pire .*kesten"),
    ("keksi", r"kolutic[a-z]* cajn"),
    ("cokolada", r"^cokol[ .]"),
    ("pahuljice", r"zob[a-z.]* pah"),
    ("piletina", r"pilec[a-z]* (jetr|srce|srca|zeluc)", "pastet"),
    ("alat", r"lancol|top oil|svrdl"),
    ("pokloni", r"jaj[ae] .*(deko|sarena|u boji|kosar|pvc|plasti|drven|stirop|visec|ukras|figur|set_)|set .*jaj[ae]_", "cokol|kinder|majon"),
    ("meso", r"(svinj|sjecen|junec|prasec|janj)[a-z.]* lopatic|lopatic[ae] (svi|sjec|jun|jan|bk|b\.?k|bez k)"),
    ("tijelo", r"past[ae] za (pranje )?ruk"),
    ("rublje", r"omeksiv"),
    ("duhan", r"wiipod"),
    ("riblje-konzerve", r"tun[ae]_ (kom|u_|mas|bilj|sala|sa_|s_|usit|natur|povr|kuk|\d|sit|kon|fil[a-z]* u)", "steak|odrez|sushi|pastet|namaz|pizz|sendv|tjest"),
    ("bonovi", r"e-?bon_|bon(bon)? (e-?bon|bon|start|\d)|(telemach|tomato|a1|ht|tele2|telekom|simpa)[a-z ]* (e-?bon|bon|start|nadop|paket|sim)|sim kart|start paket|poklon (bon|kart)|gift card|paysafe|aircash|nadoplat|prepaid", ""),
    ("duhan", r"cigaret(?!a? ?(pap|filt))|cigaril|cigare?_|duhan|terea|iqos|vuse|heets|neo (stick|demi|class)|veo (arr|stick)|~e-tekucin|snus_|velo [a-z]|zyn_|rizl[ea]|filter[ia]? za cig|upaljac|marlboro|winston|chesterfield|lucky strike|rothmans|pall mall|ronhill|walter wolf|benston|dunhill|philip morris|l&m|sobranie|davidoff (gold|class|blue|white|slim|evol)|camel (blue|yel|filt|act)|fiit_|wiipstick|veev|elf ?bar|lost mary|nikotin|crystal .*\d ?mg|~\d ?mg/ml", "sampon|sprej|guma za|flaster"),
    ("vatromet", r"petard|vatromet|pirotehn|pyro|sparkler|sparkles|prskalic[ae](?! za)|bengal|rimsk[a-z]+ svij|orion_|petar_|konfet[ie]|confetti|~firework|snaper|crackling|birthday fountain|sky lantern|topovski|red flash|mega bomb", "keks|cokol|bombon|maska"),
    ("casopisi", r"skandi|~osmosmjer|sudok|suduk|skrivalic|krizaljk|enigm|jutarnji|vecernji list|24 sata(?! zas)|slobodna dalm|zadarski list|novi list|glas (slav|istr)|sportske nov|mjesecnik|tjednik|~povremenik|gloria (spec|mag|\d|br)|casopis|magazin_|knjig|slikovnic|zvucna slik|bojank|enciklop|rjecnik|strip_|stripovi|gregorov|he ?- ?he|novine_|dnevni list", "za knjig|torba|polica|~stalak"),
    ("igracke", r"igrack|igr[. ]|igra_|lego_|lutk[aeiu]|barbie|puzzl|plis|kocke za (ig|sl)|slagalic|drustven[a-z]+ ig|hot wheels|balon|bengalk|slime_|figuric|(boj|naljepnic|stal[a-z]+|set|farb)[a-z]*( [a-z]+)? (za )?(uskr[a-z]+ )?jaj|boja u prah.*jaj|~oslikavanj|uskrs[a-z]+ (dek|ukr|set|jaj[ae] (plas|drv))|jaj[ae] (za|dek|ukr|plas|sti|drv)|magnet_|suvenir|mjehuric|dinosaur|dino_|umjetn[a-z]+ snij|snijeg umj|~deko?rativ[a-z]+ (gran|jaj|set|bor|zec|zek|vij|figur)|(grana|gran\.) (dek|bor|umj)|kostim", "keks|bombon|cokol|cips|caj_|secer|kikirik|flips|muesli|sampon|kupka|zveka|zvak|lizal|sladol|za ps[ea]|za mack|sok_"),

    ("tehnika", r"sisac[a-z]* (za )?(kos|brad|rem|phil|bab|wahl)|sus[a-z]+ za kos|fen_|(uvijac|peglal|ravnal|glacal)[a-z]* (za )?kos|epilator|(el\.?|elektricn[a-z]+) (rost|cet|pek|gril|kuh|noz|mlin|lonac)|pekac kruh|(aparat|stroj) za|masazer", "tablet[ae]|deterd|sol_|kap[ae]_|zvak"),
    ("psi", r"(hrana |posl[a-z.]* |ogrlic[a-z]+ |sampon )?(za )?(pse_|psa_|pas_(?! u )|psi_|psic[ai]|psec[aeio])|hra[a-z.]* ?(za )?(ps[ae]?|p)\.|pedigree|chappi|cesar_|dog(gy)? (food|chow|men|snack|adult|dry)|darling|dentastix|frolic|friskies.*(_pas_|_pse_|_sp_|dog)|eukanuba|wanpy|brit (care|prem)|kony_", "hot ?dog|morski pas|igr|plis|figur|patrol|puzz|majic|carap|salic|salat|dreslng|dressing|umak|preljev|sapun"),
    ("macke", r"(hrana |posl[a-z.]* )?(za )?(mack[aeiu]m?a?_|macj[aei]|mac\.|macor)|whiskas|felix_|kitekat|sheba_|gourmet (gold|perl|mon|rev|crys|mult|nat)|friskies|catsan|purina|cat (chow|food|yum|st)|cats_|dreamies|perfect fit|~sterilcat|queencat|brekkies|gimcat|pijesak za", "igr|plis|figur|puzz|majic|carap|salic|cipel|~posip|knjig|dje[cv]"),
    ("zivotinje", r"vitakraft|vk (mal|vit|vrec|stap|men|krek|kreker|hran|mix|kun|hrc)|(hrana|krmiv[ao]|posl[a-z.]*|kreker) (vk |za |hobby )*(ptic|papig|zec|kunic|glod|hrck|zamor|rib[ei]c?|korn|mal|sred|vel|cin|kan)|~za (ptice|papig|zeceve|glodavc|hrck|kokos[ie]|nesilic|svinje_|pilice|stoku|zamorc|mini kun)|~kornjac|krmn|krma_|krmiv|kanarin|akvarij|sijeno|hobby vit|vita goodies|~za izmet|stocn|povod[an]", "klopk|mamac|otrov|igr|plis|jaja|juh"),

    ("dezodoransi", r"dez[ao]d|dezod|deo_|antipersp|roll ?-?on_|rexona|axe_|fa (deo|spr)|old spice|parfem|parf\.|edt_|edp_|toal[a-z.]* voda|voda toal|kolonjsk|(adidas|denim|str ?8|nivea|dove|playb[a-z]*|brut)_.*(_deo|spr[ea]j?_|_edt)|borotalco|str ?8_|body ?(spr|mist)|dezic", "osvjez|svijec|omeks|samp|_tus|_tus\\.|sapun|sjekir|kupk|_lak_|losion|brij|~p/b"),
    ("brijanje", r"~brijan|brijac|britv|gillette|wilkinson|zilet|~p/b_|~after ?shave|depil|veet_|bic (flex|comf|sens|sol)|pitralon|~nakon brij", "aparat|philips|braun"),
    ("djecja-hrana", r"hipp?_|hippis|bebi (kek|kas|hran|pap|voc|mlij|prem|mil)|bebivit|bebimil|aptamil|frutek|cokolino|nan_(?!.*kruh)|~dojenc|djecj[a-z]+ (hran|kas|mlij|obr)|humana_|milupa|kasic[ae]_|nestum|novalac|kas\.? ?(hip|frut|lino|voc)|lino (kas|frut|pire|juh|njup)|~njupalic|zitn[a-z]+ kasic|adaptiran|~mlijecna formula|(griz|keks|caj|voda|sok|kasa).* za (beb|dje)|bebe (griz|kek)|karamelino|medolino|o'?plant bio|~pouch|cerelac|sinlac", "igrac|metal|pastet|maramic|pelen|samp|_ulje|krem|losion|kupk|prasic|kasica pras|pjenus"),
    ("pelene", r"pelen|pampers|dudic|duda_|bocic[ae] (za|mam|beb|bab|dj|avent|nuk|chic|sis|tom|can)|sisac|baby|bebe_|becutan|huggies|dada_|bibi_|nuk_|chicco|canpol|tomm?ee?|mam_|johnson[a-z' ]* baby|djecj[a-z]+ (samp|krem|sapun|kup|ulj|los|vlazn|pud)|~za bebe|sudocrem|~krema zastitna sud|pavloc|penaten|mustela|gum[ae] za desni|grickalic|~za dojen", "spin|shark|babybel|corn|carrot|porti|mozz|igr|eduk|lutk|jastuk|lignj|mrkv|krump|hobot|bombon|cokol|toast|kukuruz|salat|mix|vrec"),
    ("ulosci", r"ulos[ck](?!.*(cip|obuc))|hig[a-z.]* ?ul|dnevni ul|tampon[ie]?_|tampax|always|ob (pro|norm|orig|super|comf)|o\.b\.|carefree|libresse|naturella|tena (lad|men|pan|dis|sli|ul|norm|min|max|sup|ext|com)|~inkontin|bella (perf|pant|norm|cla|tam|for)|kondom|prezervativ|durex|lubrikant|molped|kotex", "boj[ei]_"),
    ("zubi", r"zub(n|a|e|i|\.|_)|~za zub|colgate|sensodyne|sensodin|kalodont|oral.?b_|aqua?f(resh)?_|aquafresh|aq (kids|cet|past)|vademecum|listerine|parodontax|paradont|lacalut|elmex|meridol|blend-?a|vod[a-z.]+ (za )?(usta|ispir|list|colg|odol)|plidenta|signal (whi|cav|fam|long|past|kid|jun|int)|interdent|corega|protefix|biorepair|dontodent|curaprox|tepe_|odol_|pasta (kid|sign|adv|zub|l.?.?ang|bio(rep|den))|cetkic[ae] (med|sof|har|oral|colg|djec)|pro-s cetkic", "bombon|zvak|cesnjak|cokol|pila"),
    ("papir", r"toalet[a-z.]* ?(pap|vlaz)|toa?l?\.? ?pap_|wc papir|pap[a-z.]* ?(toa|ruc|maram|kuh)|maramic|mar\. |rucnic[a-z]* (pap|kuh|\d ?/)|ruc[a-z]*\.? ?pap|ubrus|kuh[a-z.]* ?(rol[ae]|papir|ruc|ubr)|vlazn[a-z.]+ (mar|toa)|vl\. ?mar|zewa|perfex", "arf_|clean|cisc|za pod|namjest|stakl|dezinf|drzac|stalak|tkanin|~svilen"),
    ("rublje", r"~(za|pranje) (rub(lj|\.|_)|vesa|ves_)|vesh|omeks|om(ek)?\.|om (dax|coc|sil|len|orn|per|vio)|ariel|persil|faks_|lenor|silan_|perwoll|vanish|ornel|weisser|coccolino|dash_|bonux|rex_|woolite|lovela|dixan|varikin|calgon|~odstranj[a-z]+ mrlj|mrlj|k2r|~colou?r catcher|merix|duel (aut|pra|gel)|savex|perla (det|gel|ves)|perlice mir", "susil|kosar|stalak|dask|stipalj|konop|zica|torb|mrez|jaj|kod za|bubanj"),
    ("posude", r"~(za|pranje) (pranje )?(posud(?!.*(za|dub))|sud[ea]|sud\.|strojno)|det[a-z.]* ?(za )?(posud|sud|fros|jar|lik|pril|fair|cek)|fairy|jar_(?!.*(ulj|sto))|somat|finish_|likvi|pril_|perilic[ae] pos|tablet[ae] za (stroj|per)|spuzv|zic[ae] (za|inox|cel|spi)|sol (tablet|za per|reg)|frosch|pur (sec|det|act)", "line_|presvl|kup|cvij|obuc|kozu|masaz|_tus|lic[ea]|ocjed|kosar|stalak|krpa|mlin|brus|zid|ruc[ek]_"),
    ("rublje", r"det[. ]|deterd|deterg|det[a-z.]* ", "posud|sud[ea]|cvijet|detalj|detec|podov"),
    ("ciscenje", r"~(za|sredstvo za|sred\.? ?(za )?) ?(cisc|cis\.)|domestos|cif_|ajax_|bref_|duck_|wc (gel|osv|net|duck|blok|cis|fris|sred|cet|sanit|kos|akt)|cillit|mr\.? ?(prop|musc|mag)|mister (cl|prop)|don ?salt|ace_|izbjelj|osvjez[a-z.]* ?(pr|zr|air|wc|amb|sob|mir|za|aer|gla|autom|ref)|air ?wick|airwick|glade_|ambi ?pur|zogla?|mop_|moc?o vil|metl[aei]|krp[ae]|part?vis|vileda|sredstv|sred\. ?|~za (podove|stakla_|kupaon|kamenac|parket|odvod|tepih|pecnic)|odcep|insektic|raid_|biokill|~protiv (insek|komar|moljac|mrav|zohar|os[ae]_)|sprej.*(muh|komar|insek|dipterol|zoh)|dezinf|solna kis|arekina|sidol|pronto_|asepsol|arf_|dix_|smac_|sanitar_|pink stuff|rukavic[ea] (lat|nit|vin|jedn|kuc|gum|za kuc|za sud|log|med|dax)|dax ruk|maramic|mar\. |cista[cv]|denaturir|alkohol[a-z]* (za|med)|klorn", "tijel|lic[ae]_|set za|prostir|stalak|ukras|tepih [^z]|zavjes|sanitarni sil|jogurt|voc|napitak|povrc|elektr|~robot"),
    ("tijelo", r"sol za kup|kupk|gel (za )?tus|tus|gel(_| ).*_tus_|~tus gel|sapun(?!ic)|losion|mlij[a-z.]* (za )?(tij|suncan|lic|cisc|nakon|posl|poslije|dem)|mlijeko za [^kd]|~za tijelo|~za ruke|ruke_ krem|nivea|dove_|palmolive|suncan|~spf ?\d|~zf ?\d\d|~za suncanj|~after sun|neutrogena|atrix|biobaza|lactacyd|intimn|piling|ulje za (tij|mas)|le petit|fa (gel|sap)|~za stopala|spuzva za (kup|tij|tus)|pjena za kup|fresh line|mixa_|sebamed|balea|vazelin|kantarion|vrazj[a-z]+ kan|naturel mag[a-z]+ gel|ambre sol|piz buin|garnier (body|amb)|krema (za ru|ros|zor|nog|univ|kon|gli)", "samp|auto|spray za boj|_lak_|lice (kr|ma|se)|~_micel|maska|~za usne|serum|drzac|dozator|posuda|stalak|zavjesa|mrez|podmet|tusin|prostir|pec(ivo|en)|bombon"),
    ("kosa", r"sampon|samp\.? |regenerator|~za kosu|~za kose|~kosu_|head ?(&|and) ?should|h&s|pantene|elseve|schauma|syoss|palette_|boja (pal|cast|col|gar|exc|lor|syo|lond|pref|nec|kol|koles)|excell(ence)?_|garnier (col|olia|fruct|bot)|fructis|gliss|taft_|wella|casting|(color|colou?r) (nat|sen|pje)|olia_|nizoral|koloran|londa|cesalj|cetk[ae] za kos|~color pjena|nectra|schwarzkopf|syos|igora|~vlasist|rajf|ukosnic|snal[ae]_|kopc[ae] za|gumic[ae] za kos", "tepih|auto|sapun"),
    ("lice", r"~za lice|~za lic[ea]|lice_|maskar|masker[ae]|ruz(evi)?_ (za|us|ess|loo|max|eve|mat)|~lak za nok|nokt|puder(?!.*(sec|pas))|korektor|micel|~micel|mic\. ?vod|tonik|serum|krema (dnev|noc|hidr|prot|za l|bb|cc|eve|anti|nat|dan|afr)|(dnevn|nocn|hidratantn)[a-z]+ kr|bb krem|olay|loreal|l.oreal|revitalift|maybelline|essence|catrice|olovk[a-z]* za (oci|obr|usn)|sjenil|aceton|skidac (lak|smin)|~za usne|lip (balm|gl)|labello|blazinic|vat[ae]_|stapic[a-z]* za us|~trepavic|eveline|afrodita|sminka|rumenil|primer_|~eyeliner|kist[a-z]* za smin|krema rosal|tangle|maska za l", "caj_|cokol|kosu_|_tus|juh|pas[a-z]* za zub|rublj|podov|~staklena vata"),
    ("vitamini", r"vitamin(i|sk[a-z]+ tab)?_ ?([abcdek][ \d]).*(tabl|kaps|\dmg|\d mg|iu_|dir|sum|kap)|(tablet[ae]|tabl\.?|kapsule|kaps\.?|vrecice|direkt)_.*(vit|magn|kalc|cink|mult|omeg|zelj|imun)|sumec[a-z]+ tab|tablet[ae] .*sum|magnezij_|magnesium|(vit[a-z.]*|vitamin) [bcd]\d* .*(\d ?mg|\d ?iu)|cink_|omega ?-?3_|kolagen_|collagen_|probiotik|ginkg|melaton|whey|kreatin|creatin|bcaa|l-?karnit|protein[a-z]* (prah|u prah|izol)|natu?r[ae]l (mag|vit|cin|kal|multi|omeg|direkt|sum)|centrum_|supradyn|propolis (kap|spr|tab|tin)|ehinac|~riblje ulje|valerij|~regulator prob|vegevita|dietpharm|~dodatak preh|elektrolit|spirulin|psyllium|~megafit|cedevita vit", "voda_|sok_|krem|sampon|gel_|serum|mask|napit|jogurt|mlijek|past[ae]|deo_|losion|maramic|pice_|bombon|zvak|caj_|nektar|sirup|juh|muesli|keks|sud[ea]|perilic|kava|_ribe_|_psi_|instant|baterij"),
    ("ljekarna", r"flaster|hansaplast|leukoplast|zavoj_|zavoji|gaz[ae]_ (ster|hid|kom)|test (na |za )?(cov|tru|dro)|antigen|~(digit|bezkon|beskon)[a-z]+ (term|topl)|toplomjer|melem|bepanthen?|inhal|vodikov p|~zastitna maska|mask[ae] (zas|med|kn|ffp|kir|jed)|kompres[ae]|naoc[a-z]+ (za )?(cit|diop)|tlakomjer|krpelj|komar.*(sprej|losi)", "usne|lipbalm|lip_|kruh"),

    ("alat", r"destilir|motorn[a-z]+ ulj|ulje (mot|za lan|hidr|mjen|2t|4t)|antifriz|tekucin[a-z]* (za )?(vjet|stak|lje|zim)|ljetna tek|zimska tek|sunce?v sjaj|cockpit|wd-?40|auto ?(osv|kuk|sam|mir|pri|koz|sje|tep|pres)|autopresv|mirisi? (za )?auto|cist[a-z]+ felg|(radn|vrtn|zastitn)[a-z]+ ruk|rukavic[ea] (vrt|rad|zas|s pu|pu_|koz|var)|klopka|misolov|mamac|muhomlat|ljepilo za (ker|plo|drv)|sprej (za (obuc|boj)|boj|sreb|zlat|akril)|~za cipele|~za obucu|zic[ae] (poc|bod)|konop[ac]?_|boj[ae] (za )?(zid|drv|met|akr|unut|fas)|lak za (drv|par|cam)|~grobn|~nadgrob|izolir|kabel prod|ulozak el", "vrec|torb"),
    ("odjeca", r"ulos[ck][a-z]* (za )?(cip|obuc)|kup[a-z]+ kos_|bade ?mant|zlica za cip", ""),
    ("vrt", r"sjem(e|\.|ena)_(?! (konop|lan|bund|sun|sez|chia|cia))|~niski_? .*(cud|visok)|lucic[ae]_|gnojiv|supstrat|zemlja_|~za cvijece|~za agrume|humus za|treset|plantella|buket|cvije[ct](?! sol)|cvijec|cvjet[a-z]+ (u|ar|lon|sak)|ruz[ae]_ (\d|um|cr|bij|roz|saks|rez|lon|mini|cm|xl|\()|tulipan|orhidej|krizantem|hortenz|ciklam|peonij|sadnic|lukovic[ae]|lavand[ae] (u|lon|fi|\d)|maceh|begonij|gerani|muskatl|~pelargon|poinset|bozicn[a-z]+ (zvijezd|psen)|(ruzmarin|bosilj[a-z]*|lavanda|menta|persin|timijan|kadulj[a-z]*) (fi|lon|u lon|p ?\d|t ?\d|\d+ ?cm|teg)|saksij|zardinj|tegl[ae]|lonac za cv|lonca?nic|kakteja|sukulent|jelk[ae]_|bor(ovi)?_ (u|norm|sad|sjec)|trav[ae]_ (sj|mj)|malc_", "caj_|sapun|svijec|~mirisni|osvjez|samp|_tus|sat_|slan|puzz|igr|krema|parf|salvet|pivo|med_|vino|deterd|omeks"),

    # food phrases that mean something else than their first word
    ("pokloni", r"(poklon|prigod|slatk|uskrs|bozic|bozicn|djecj)[a-z]*\.?( [a-z]+)? paket|poklon[a-z]* (kut|mix)|bozicn[a-z]+ (kutija|vrecica) .*\d ?g_|kids mix|slatki mix|paketic|(vreca|cizma|carapa) .*slatk", "kozm|nivea|deo|tus|spice|afrod|dove|axe|kosu|vino|kava|cm_|vrec.*cm"),
    ("deserti", r"riz[ae] na mlij|mlijec[a-z.]* (riz|des|snit|odr|griz)|mlij\. ?(des|riz)|kinder (ping|mlij|milk s|maxi king)|panna ?cot|sutlij|creme? bru|(sir|svjezi sir) .*(dukatino|s voc)|belriso", "jogurt"),
    ("biljni-napici", r"(napitak|nap\.|mlijeko|pice|drink|barista)[a-z ]*( od| biljn)?.*_(badem|soj|soya|zob|kokos|riz|ljes|konop|lupin|pist)|(sojin|bademov|zoben|rizin|kokosov|biljn)[a-z]+ (napit|mlij|pic|nap|drink)|(soja|zob|badem|riza|kokos) (napit|mlij|pice|drink)|~soja drink|alpro (nap|soj|bad|zob|kok|bar)|oat ?ly|joya_ (nap|soj|zob|bad|riz|dr)|oat_ (dr|bar)|natumi", "jogurt|vrhnj|caj_|kava|_sok_|samp|losion|cokoladno mlij|kak[ao]|prah.*prot|rum_|liker|desert|ledeni|gaz|gazir|voc"),
    ("slatki-namazi", r"maslac.*kikir|kikir[a-z.]* (maslac|krem|puter|namaz)|javorov|agav|(namaz|krema?)_.*(cok|ljes|kak|duo|lino|pist|slat|kiki)|(cok|ljes|kak|nug|pist)[a-z.]* (namaz|krem[ae]?_)|desertni prelj|pokusni prelj|~preljev.*(cok|kar|voc|vani|jag|sum)|lino ?lada|nutella_(?!.*(bisc|cook|b-?rea))|eurokrem|viki krem|dzem|marmel", "keks|napol|vafl|vafel|cokolada_|torta|kolac|jogurt|donut|croiss|kroas|pecivo|ruke|tus|lice|puding|oblat|sladol|kava|bombon|ruksak|bioba|krafn|milka|cokol[a-z.]* (dor|lind)|praline|muesli|granol|salata|rolad|buhtl|savij|strud|puz_"),
    ("brasno", r"vanil[a-z.]* ?sec|secer (u prah|van|pra)|sec[a-z.]* u prah|pras[a-z.]* ?za ?(pec|kol)|(kokos|pseni|kukuruz|razen|pir|heljd|zoben|rizin|bademov|slanut|sojin|integr)[a-z.]* ?bra|mjes[a-z.]* za (kr|pi|pal|kol|tor|fri|muf|waf|vaf|dom|uls|bra|gl|am)|smjes[a-z.]* za (kr|pi|pal|kol|pe)|mjesavin[a-z]* za [a-z]+ palac|bras[a-z.]* mj|kor[ae] (za )?(tor|ob|tam|svi)|biskvit[a-z]+ kor|~aroma (rum|van|lim|mar|bad|nar|ml)|arom[ae]_|glazur|soda bik|limunsk[a-z]+ kis|~oblatn|puding.*(_[34567]\d ?g_|vrec|dolcela|dr\.? ?oetk|3-?pack|5/1)|krem[a-z]* (za|sn[ie]|prah)[a-z ]*(tor|kol|snit)|slag[a-z]* ?(krem|pjen|u prah)|vino ?bran|vinob_|konzervans|mak_ (plav|mlj)|dekor.*(tort|kol)|(mrvic|perl)[a-z]+ (sec|cok|sar)|kokos (bras|str|rib|mlj)|kokosovo bras|listovi za bak|taste of chr", "protein|zott|kruh_ |cips|kasa|sok_|caj_|mlijeko|cvij|sprej|ulje|svijec|posip|kosarica|difuz|ruke|modl|kalup"),
    ("gotova-jela", r"sendvic|send\.|sushi|susi_|(rizoto|rizot|cobanac|gulas|sarma|lasagn[ea]|musak[a-z]|punjen[a-z]* papr|filek|tripic|graha?|fazol|varivo|pasticad|salat[ae]|njok[ia]|stubic|polpet[ae]|pire|prilog|juha)_.*(gastro|konzum|_ts_)|gastro (riz|sal|jel|gul|juh|pr)|gotov[ao] jel|dnevno jelo|wrap_|tortilj[a-z]* (pil|sun|tun|s pil|s tun)|topli sendv", "keks|kruh|toast|tost|sladol|kobas|ocat|ulje|_kg_|cvrst|maker|toster|vrec|preljev"),
    ("sokovi", r"led[a-z.]* ?caj|ice ?tea|fuze|djecj[a-z]+ (sam|pjen)|voc[a-z.]* (nap|sok|pic|sir)|sirup|instant nap|vitaminsk[a-z]+ (inst|nap)|cedevit|sensation_|limunad", "kasalj|javor|agav|kava|cappu|secer|protein|bombon|cvijec"),
    ("gazirano", r"gaz[a-z.]* ?(sok|pic|nap|bez)|(sok|pic[ae]|nap[a-z.]*)_? ?(neg)?gaz|energ[a-z.]* ?(pic|nap|dri|nek)|energy (drink|dr|mix|nap)|(pice|nap[a-z.]*|sok) .*(monst|guarana|red bull|hell_|izoton|_iso_|schwepp|_cola)|jamnic[a-z]* .*(naranc|limunad|_bitt)|narancada|tonic (wat|\d)|~ tonic_|bitter lem|kola_ |ginger ale", "negaz|bombon|voda_|zvak|tijel|lice"),
    ("juhe", r"(instant|inst\.|ins\.)[a-z .]*(juh|rez|nood|jel|tjes|azij)|(tjest|rezanc|nood)[a-z.]*_.*(instant|indomie|cup_)|jelo u (cas|vrec)|maggi (nood|juh|inst|azij|saucy|koc)|saucy nood|kock[aeu]?_? (za j|gov|kok|pov|pil|sun)|juh[a-z]+ kock|krump[a-z.]* pire|pire krump|cous ?cous s|fini.?mini", "kasa|keks|cokol|umak|kava|led_|kikir|~drvene|meso|mes[a-z]+ kock|gulas"),
    ("konzerve", r"grah.*(lim_|limen|konz|zorel|bonduel|zapec|podrav|_ko|heinz|/\d|salat|staklen|crveni 4|bijeli [48])|kukuruz.*(sec|konz|_lim|zorel|bondu|/|sla[dt]|podr|zrn[oa]_|340|285|212|staklen)(?!.*(smrz|ledo))|(grasak|mahun[ae]|gras\.).*(konz|_lim|vapeur|bondu|zorel|podr|/\d|staklen)(?!.*(smrz|ledo|zamr))|sampinjon[ia]?.*(rez|konz|cij|_u_|/|staklen)|(djuvec|duvec|artic|sparog|paprik[ae]|patlid|cikl[ae]|celer|krastav[a-z]*|cvjetaca|kupus|feferon[a-z]*).*(_kis|konz|_lim_|zorel|rezan[ae] [23]|/|naliv|ocij|podr|staklen|tegl|u ulju|_oct|filet|pecen|roland|natur ?et|u o)|kis[a-z.]* (kup|kras|pap|pov|luk)|kupus_? ?kis|povrc[ae] u oct|(meks|kinesk)[a-z.]* ?(mix|sal).*(lim_|gold|_1\d\d|_2\d\d)|mix meks[a-z]* 1|tartuf[ia]? (crn|bij|u|cij|car)|(carpac|krema|namaz) .*tartuf|cijeli tartuf|mijesana sal|sus[a-z.]* raj|rajcic[a-z]* sus|vinova loz|srce palm|kapar[ie]", "cips|juh|sjem|umak|kruh|pizz|smrz|ledo|zamrz|cips|sir_|salam|kobas|ulje_|suh[ai]_|mljev|svjez|mreza|ketchup|mak_|slana? srd|zacin"),
    ("umaci", r"rajcic[a-z]* (pas|konc|pel|sjec|dvos|usit|pir)|(sjeck|pasir|ocis|gulj|pel)[a-z]+ rajc|(sok|konc[a-z.]*|pire) (od )?rajc|tartufata|passat|pasat|dvostruki konc", "juh"),
    ("smrznuto-povrce", r"(ledo|smrz|zamrz|zam\.|sm\.)[a-z]*_? .*(gras|mah[ue]|spin|povr|voc|malin|jagod|borov|visnj|brok|kuku|sumsk|cvjet|prokul|mjes|_bob_|_mix|djuv|duvec|minestr|kelj|blitv|tikv|kupin|mrkv|kines|royal|carsk|meksic|franc|gljiv|vrganj)|(gras|mahun|spin|povrc|brokul|malin|visnj|jagod|borovnic|prokulic|bob|cvjetac|minestron|djuvec|duvec|kupin|sumsk|kuku|mjesavin|gljiv|vrganj|sampin|cikla|sljiv|blitv|kelj|mrkv)[a-z]*_? .*(smrz|zamrz|ledo|zam\._)|(kines|royal|carsk|meksic|franc|farmer|ljetn|wok|premium|dalmat)[a-z.]* ?(mix|mjes)[a-z.]* .*([3-9]\d\d|1|2,5) ?k?g|(minestrone|duvec|djuvec).*(bakina|frikom)|mjes[a-z.]* pov|povrce (za|mij)", "king|sladol|kornet|quat|pizz|strud|savij|pit[ae]_|tijes|burek|pohan|pan\\.|pile|rib[al]|juh[ae] |nood|jogurt|lignj|osl|sok_|kruh|kroket|medalj|okrugl|knedl|krumpir|pomm|umak|zacin|konz|sir[aou]?_|slad|vegeta|caj|grah s|kesten|~150 ?g|~bomb"),
    ("smrznuta-jela", r"(smrz|zamrz|ledo)[a-z.]*_? .*(tije|lisn|pizz|bur|krok|str|njok|okrug|knedl|savij|pit[ae]_|_pom|krumpir|palac|valjus|pohan|panir[a-z]+ sir|lasag|becki|cordon)|(njok|lisn|pizz|burek|kroket|knedl|okrugl|savijac|strudl|pit[ae]|pommes|pomfr|valjusc)[a-z]*_? .*(smrz|zamrz|ledo)|mozz?arell?[a-z]* stap|stapic[ia]? (od )?(mozz|sir)|(lisnato|vuceno) tij|tijesto (lis|vuc|za (pi|bu|sav|stru|lis))|pizz[ae](?!.*(zac|umak|sir_|_ris|bras|zacin|ulje|kalup|tava|pecivo|ploca|rezac|noz|kutij))|italpizza|pomfri|pommes|krumpir[a-z]* (krisk|pomm|stap|za pec|wedg|1/8|prz|smile)|mc ?cain|kroket|okruglic|knedl|nuggets|cordon|kore za (bur|sav|pit)|corn dog|bece?k?i odrez|panir[a-z.]* (sir|pil|stap|ods?r|file pil|med)|medaljon|strukl[ai]|spring roll|proljetn[a-z]+ rol", "umak|flips|cips|mlinar|keks|zacin|junet|sladol|~vakuum|teleci|svinjski med|kalup"),
    ("salame", r"(cajn|zimsk|posebn|parisk|ekstra)[a-z.]* ?kob|kob[a-z.]* ?(cajn|zimsk|poseb|paris|ekstra)|dimljen[a-z]* (sv|vr|reb|sun|bun|but|kar|kol|rep|jun|pec|pur|pil|lung|rol|gov|mes)|(vrat|rebr|bunc|but|kar|kare|kolj|rep|lungic|pecen|prsa|file|purica|puretina)[a-z]*_.*(dimlj|suhi?_|susen)|suh[aio] (vr|sun|reb|pec|bud|lung|mes)|(pure|pile)[a-z]+ (prs[a-z]* (nar|u o|u ov|del|dim|na)|nar|sal|sun|par|eks)|prsa (pur|pil)[a-z.]* (nar|u o|del|dim)|s&f pur|becka vp|~becka_ vp|jeli_", "hrenov|losos|pastet|sir_|jaj|vrecica pap|hot"),
    ("juhe", r"juh[aeiu]?_|juh\.|juha", "drob|sol|losos|bio kocka|tanjur|zlic|krpic|rezanc|mjesav|povrce mij|~za juhu"),
    ("meso", r"(gulas|cobanac) (koc|mes)|kocke (za )?gul|meso (za|ml|od|jun|svi|mij|gov|tel)|mljeven[a-z]+ (mes|jun|svi|mij|pur|gov)|(jun|svi|pur|mij|gov|tel)[a-z.]* mlj|gulas_? (koc|svj|mes)", "zacin|mjes[a-z.]* za|umak|pastet|konz"),
    ("zacini", r"(mj[a-z.]*|zac[a-z.]*|preparat) ?za (cev|ros|mes|grill|pil|rib|plj|gul|juh|vari|umak)|paprik[ae]_? .*(mlj|sus|dim|slat.* \d\d ?g)|mljeven[a-z]+ papr|crvena papr[a-z.]* (mlj|slat|ljut)|paprika (mlj|slat|ljut|dim)|cesnjak (gran|mlj|u pr|sus|pahulj)|luk (gran|mlj|prz|u pr)|persin (sus|lis|kot|usit)|kuhinjsk[a-z]+ dod|dodatak jel", "cips|salam|kobas|kulen|umak|patis"),
]

# What the thing is. The first of these words in a name decides.
FORMS = [
    ("slatki-namazi", r"med_|cvjetni med_"),
    ("sladoled", r"sladol|slad[. ]|slado_|slad_|korneto|nuii|cornetto|haagen|magnum_|calippo|twister_|ben ?(&|and) ?jerr|king (ob|cok|cho|cl|van|mal|pis|kar|lj|jag|dou|fam|xx)|snjegulj|ice cream|gelato|grandissimo|carte d.or|kapri_|macho_|frutabela sl"),
    ("juhe", r"nood|nudl|bujon|temeljac|ramen_|varivo|udon"),
    ("tjestenina", r"tjest|tjes\.|tje\.|tj\.|n-tjes|spagh?et|makaron|penne|pene_|fusill|rezanc|tagliat|farfal|lasagn|lazanj|fuzi_|mlinci|mlinac_? (400|500)|tortelin|tortell|raviol|rigaton|surlic|bucatin|puzici|vermicel|fidelin|pljukanc|linguin|cannel|tarana|krpic|njok[ia]|gnocch|pasta (za|ba|de|di|la|b|fi|sp|pe|\d)|fettuc"),
    ("peciva", r"peciv|pec\.? ?(ses|sla|pri)|s\.pec|kifl|zeml|krafn|kroas|croiss|kolac|kol\.|tort[ae]_|tortina|savijac|strudl|strudel|pogacic|slanac|buhtl|burek|bureks|puz_ |fritul|ustip|donut|krostul|ora[hs]nj|orehnj|makovnj|pinc[ae]_|sirnic[ae]_|pletenic|bucnic|kremsnit|princes_|kuglof|palacink|klipic|klip_|panett?on|pandoro|baklav|sacher|muffin|mafin|brownie|7 ?days|strudla|pit[ae]_|perec[ai]? sv|viroko|bakin kol|lepinja sla|princ[ei]s kr|cheesecake|makovn|rolada_ (cok|mar|ora|bis|voc|kok|jag)|biskvit rol"),
    ("kruh", r"kruh|kruscic|kr\. |tost_|tost\.|toast(?!er)|dvopek|baguet|bagett?|ciabat|pogac[ae]|lepinj|somun|tortilj|tortill|hljeb|vekn[ai]|focacc|prepecen|pita_ kruh|naan_|francuz_|raskovac"),
    ("keksi", r"keks|vafel|vafl|napolit|napol\.?_|biskvit|domacic|petit ?beurre|piskot|medenja|oreo|cookie|jaffa|plazma|cajn[a-z]+ ?(pec|kol)|caj\. ?(pec|kol)|manner|noblice|belvita|moto_|linzer|paprenja|loacker|barni_|frondi|vanilin kif|rolad"),
    ("bomboni", r"bombon(?!ij)|bomb\.|bonbon_(?! e)|zvak(?!alic)|zvac|lizal|liza_|haribo|tic ?tac|orbit_|mentos|~gumeni bomb|airwaves|skittles|kiki_|bronhi|halls_|pez_|marshmall|sljez_|negro_|jelly|hurikan|winterfresh|smint|karamel[ae]_ (ml|sv|mi|\d|tv|kr)|dropsi?|chupa|zele_ (bom|voc|kos)|gum[a-z.]* ?bom|505_|fishermans|ricola|trolli"),
    ("grickalice", r"cips|chips|chio_|flips|smoki|kokic|krek|cracker|grickal|pringles|stapic|prutic|tuc_|perec|bake rolls|bruschett|doritos|cheetos|lays_|lay.s_|clipsy|grissin|grisin|gric_|galet|bobi_|nacho|popcorn|pop ?corn|snack_|monster munch|takis|crispy|slani mix|trubic|pom ?bar"),
    ("cokolada", r"cokolada|cokolade|cok\.|cok_|cokoladi[cn]|bombonij|pralin|pral\.|milka|kinder|bajader|raffael|ferrero|rocher|snickers|twix|bounty_|mars_|kit ?kat|lion_|toblerone|ritter sp|lindt|lindor|dorina|merci_|m&m|smarties|griotte|zivotinjsko|bananic|after eight|choco|toffif|cokoladn[a-z]+ (jaj|zec|djed|plo|fig|bana|bar|bom|zek|nov|kug)|~jaj[ae] cok|djed .*cok|protein[a-z]*_? (bar|plo|cok)|(bar|plocic[ae])_|corny|plocica|energetska pl|dubai|marcipan|tabla_|sne[zs]ka"),
    ("pahuljice", r"pahulj|mu+e?sli|musli|granol|corn ?fl|cini ?mini|chocapic|zitaric|kasa_|kase_|kellogg|posij|mekinj|cheerio|lino pil|kuglic[ae] (cok|zit)|zitn[a-z]+ (lop|jas|jast|kug)|porridge|trix_|tresor"),
    ("slatki-namazi", r"med_(?!\.)|pekmez|preljev_(?! za sal)|topp?ing|nadjev_|nugat krem|lino ?lada|nutella|zele od|ekstra dzem"),
    ("caj", r"caj(ev[ia]|a)?_|cajevi|~vruca cok|topla cok|cokol[a-z]+ top|kras ?expr|ovomalt|benquick|teekanne"),
    ("kava", r"kav[aeu]_|kav\.|espres|cappu|capuc|kapuc|capp\.|capp_|nescaf|caffe|coffee|3u1|2u1|3 ?(in|u) ?1|macchiat|latte_|ness_|frappuc|ice ?caff|divka|cikorij|bijela kava|zamjen[a-z]+ za kav|starbucks"),
    ("biljni-napici", r"oatly|joya_ "),
    ("zestoka", r"rakij|vodk|votk|gin_|rum_|whisk|viski|liker|konjak|cognac|brand[yi]_|vinjak|pelinkov|tequil|tekil|aperol|campari|martini|travaric|sljivovic|lozovac|viljamov|medic[ae]_|orahovac_|amaro_|baileys|bitter_ (zel|lik|bil)|absint|loza_ |aperitiv|jager(?!.*sir)|jegermaj|stock 84|biska_|grappa|ouzo|sambuc"),
    ("pivo", r"piv[oau]_|piv\.|radler|cider_|lager_|somersby|ale_"),
    ("vino", r"vin[oa]_|vin\.|pjenus|sampanj|champag|prosec|spritz|bermet|sangri|cuvee|cuveé|kuhano vin|vino"),
    ("gazirano", r"coca|cola_|kola_ (?=.*\d ?l)|pepsi|fanta_|sprite_|schweppes|cockta|7 ?up_|red ?bull|monster_|hell_|sinalco|pipi_|mirinda|jupi_|burn_|gatorade|powerade|izoton|nara_ (\d|pet|gaz)|~ energy_ .*(0[.,]|ml|l_)|orangina|~pice nara|kombuch|shot_"),
    ("sokovi", r"sok_|sok\.|sokovi|nektar(?!in)|nekt\.|juice|smoothie|cappy|juicy|vindi_|multivit|capri.?s|pago_|pfanner|napitak|nap\.|pic[ea]_|neg[. ]pic|hidra_|tropic_|limunad|aloe vera (na|dr|so|\d|[a-z]+ [a-z]+ \d)|toco_ |juic_|frooty|rauch|pingo_|dona_|fructal"),
    ("voda", r"vod[ae]_|min[a-z.]* ?vod|jana_|jamnic|studena_|studenac_? \d|radensk|roe?merquel|sarina|sara_|donat_|kala_|evian|~negazirana|mivela|pellegrino|aqua (viv|pan|ne)|acqua"),
    ("pastete", r"pastet|past[e]_|argeta|mesni (dor|nar|gav)|mes\. ?nar|dorucak mes|gulas|corned|jetr[a-z]+ pas|fazol|filek|tripic|sarma|cobanac"),
    ("gotova-jela", r"rizot|salat[ae]_ .*(pil|tun|_jec|kus|tjest|fran|rus|gril|cez)|(francusk|rusk)[a-z]+ sal|pasticad|musak|jelo_"),
    ("kobasice", r"hrenov|hren\.|kobas|kob\.|cevap|pljesk|debrec|krvavic|cesnjovk|cesnjovac|safalad|raznjic|kranjsk[ae]_|burger(?!.*(pec|umak|kruh))|frankfurt|hot ?dog|rostiljk"),
    ("salame", r"salam|sunk[aeu]|sunkaric|prsut|slanin|pancet|kulen|mortadel|parizer|parisk|buncek|budol|vratin|pecenic|spek_|cvarc|cvark|cvarak|svargl|tlacenic|extrawur|extra (sa|100|18)|bresaol|suho ?mes|suhomes|chorizo|pepperoni|jeger|jager|milansk[ae]_|tirolsk|lovack[ae]_ (kob|sal|\d|nar|vp)|narezak_|~u ovitku|rozeto|ombolo"),
    ("vrhnje", r"vrhnj|vrh\. ?(kis|za)|mileram|slag_|kajmak|hum+us|namaz|krem ?sir|philadelph|abc (sir|sv|cl|kr|nam|fit|light)|tzatz|cacik|pavlak|gavrilovic nam"),
    ("maslac", r"maslac_|margarin|margo_|rama_|omegol|~biljna mast|ghee"),
    ("deserti", r"puding|pud\.|desert|monte_|dukatino|paula_|tiramis|mousse|profiterol|souffl|panna_"),
    ("jogurt", r"jogurt?_|jogurt|jog\.|jog_|kefir|acidofil|activia|actimel|skyr|bifid|b\.? ?aktiv|kis[a-z.]* ?mlij|mlijeko kis|ayran|dukatos|fruchtzw|frutis_|vocko|lgg_|bioaktiv|sensia|~sojin proizv|jogobel|protein[a-z]* (nap|shake|drink|sh)|probiot"),
    ("mlijeko", r"mlijeko|mlij\.|mlije?[. ]|mlijeka|mlijecn[a-z]+ nap|milk_ (?!cok|choc)|sirutk|mlijek"),
    ("sir", r"sir(evi)?_|sir\.|sirni|gaud|goud[ae]|edam|ementa|parmez|parmig|grana pad|mozz|mozar|mocar|feta_|trapp?ist|cheddar|brie_|camemb|gorgonz|ricott|skut[ae]_|mascarp|paski_|topljen|livanjsk|travnic|halloum|burrata|kackav|tilzit|pecorin|provol|dimsi|maasdam|ribanac|podravec|grojer|gruyer|raclet"),
    ("umaci", r"umak|umac|umaci|ketchup|kecap|majonez|senf|ajvar|pesto|bbq_|tartar_|sos_|salsa|dressing|preljev za sal|tabasco|pelati?_|polpa|sugo|bolognes|pindjur|pindur|pindzur|ljutenic|hren_|guacamol|wasabi|koncentrat"),
    ("ulje", r"ulj[ea]_|ocat|octa|acet[oa]|kvasin"),
    ("secer", r"secer|sladil|stevi|natreen|fruktoz|ksilit|eritrit|zasladiv|cvijet sol"),
    ("brasno", r"brasn|bras[.n]|bras_|bra\.|kvas[ac]|kvasac|prasak za|zelatin|zelin|mrvic|panko|fondan|mars?cipan|griz_|palent|pura_|skrob|gustin|ekstrakt|vanilij[ae] (st|mah)"),
    ("riblje-konzerve", r"tun[ae]_(?!.*(odr|ste|fil|svj|smrz|pecena))|tunj|tuna\.|sardin[aeu]|rio mare|eva (tun|sar|skus|slan|los)|inc?un|srdel[ae].*(ulj|umak|limen|slan)|slan[ae] srd|skus[ae].*(ulj|umak|dim)|haring|sardi mare|riblj[a-z]+ (pas|sal|nam|konz)"),
    ("riba", r"rib[ae]_|riblj|losos|oslic|osl\.|srdel|orad[ae]|brancin|pastrv|saran_|lignj|hobotnic|skamp|kozic|dagnj|bakalar|skus[aeu]|list_ (fil|sm)|pangas|som_|smud|plod[a-z]+ mor|sipa_|sipe_|sipic[ae]|surimi|gavun|giric|zubat|lubin|kalamar|aljask|gamber|vongol|rakov|jakobov|muzgav|skoljk|mare_ |kamenic|jegulj|inkarn|kapic[ae]_ (jak|sv|\d)|skarpin|tun[ae]_"),
    ("zacini", r"zacin_|zacin[ia]_|zac\.|vegeta_|kotanyi|fant_|knorr (zac|dod)|mjesavina zac"),
    ("riza", r"riz[ae]_|kus ?kus|couscous|bulgur|kvinoj|quino|tofu|seitan|tempeh|slanut|lec[ae]_|jecam|jecm|proso_|rizin papir"),
    ("konzerve", r"kompot|tursij|ukiselj|artic|feferon|kapar[ei]|cikla_ rez|krastavci|paprik[ae] rez"),
    ("smrznuta-jela", r"valjusc|strukl"),

    # not food
    ("igracke", r"balon|ukras|avion_|kamion|traktor|tenk_|bager_|lopt[ae]|kolut|kolo_ (int|pl|\d)|madrac_ (int|za pl|na nap)|disalic|naoc[a-z]+ (za )?(pli|ron)|prsluk za pl|brodic|bor_ |zeko_|zec_ (dek|uk|cm|ker)|girland|masn[aei]_|dekorac|deko_|aranzman|vijen|lampic|lampice|zvecka|surlic. parti|traka (sur|ukr|sat)|sapunic|yoyo|yo-yo|mac_ |pistolj|vodena pus|jaj[ae] deko|andeo|djed_|djed boz|snjesk|sob_ |patuljak|pisanic|polic[a-z]+ set|set polic|trkaci|ruksak ig|rodendan|masinic|zastav|kruna_|krunica|pinjat|slinavac"),
    ("svijece", r"svijec|svjec|lampion|lumin|baterij|duracell|varta_|energizer|zarulj|led (zar|e27|e14|lamp|svj|tra|ref)|produzn|sibic|zigic|smirna_|difuzer|reflektor|svjetiljk"),
    ("vrecice", r"vrec[a-z.]*_|vrec\.|alu(minijsk[a-z]+)? ?fol|alufix|folij|papir za pec|pek ?papir|salvet|salv_|salv\.|celofan|cackal|slamk[aei]|tanjur[a-z]* (plast|pap|pvc|jednok)|cas[aei] (plast|pap|pvc|jednok)|~jednokrat|pikalic|kosaric[ae] pap|pergament|tuljc"),
    ("dom", r"lavor|kanta_|kante_|kant[ai]\.|kadic|korit[oa]_|kosara_|kos_ (za|pl)|susil|stipalj|dask[ae] za glac|vjesalic|kukic|zavjes|prostirk|tepih|otirac|okvir_|vaz[ae]_|ulozak za vaz|kutij[ae]_ |ladic|polic[ae]_|stalak|jastu[ck]|plaht|posteljin|dek[ae]_|deka_|pokrivac|stolnjak|nadstolnj|(set|garnitura) za kup|dozator|ogledal|sat_ (zid|bud)|budilic|cetk[ae]_ (za )?(wc|od|pra|ci)|termometar|sakupljac|~wc das|wc dask|podlosc|podlozak|podlosk|samoljepljiv[ia] (pod|zas)|roleta|rolo zav|~rolo_|prekrivac|navlak|hvatalj|skara_? za cip|mreza za kom|drzac|brava|umetak|zvono_|kvaka"),
    ("kuhinja", r"tav[ae]_|tava|lonac|lonc|serp|zdjel|salic[ae]|cas[aeiu]_|casic|cas\.|tanjur|noz_|nozev|vilic|zlic|dask[ae]_|posud|ribez|cjedil|cjedilj|cediljk|otvarac|vadicep|termos|boca (za|st|pl|al|spo|ter)|kalup|pladanj|podmetac|vrc_|pribor_|prib\.|dzezv|dzez[vb]|kuhac|mlin(ac)?_? (za|qa|kav|el)|pres[ae]_|ljustac|grabilic|tacn|pekac|poklopac|lijevak|spatul|mutilic|muzar|posipac|doza_|doz[ae] |tegla|staklenk[ae]_ (za|\d|s_)|zatvarac|cepovi|pritiskivac|cutur|resetk|model[ia]? za|mrezic|ocjediv|zlicic|oklagij|valjak za t|pjenjac|rezac|strugac|sib[ae] za|set (tan|cas|noz|pos|lon|za jelo|za pan|zlic|vil|za f)|escajg|bokal|plata_|garn[a-z.]* ?(cas|tan|pos)|kliješta za|klijest[ae] za ser|krpa kuh|kecelja|pregac|rukavica za p|~za tortu_|hladilo|fritez[ae] ul|bidon|shaker"),
    ("skola", r"biljeznic|crtanc|zadacnic|pisank[ae]_ (mat|crt)|blok|olovk|ol\. ?kem|kemijsk|kem\. ?ol|flomast|bojic|boj[ae] (vos|drv|vod|tem|lik|uljn)|vostan|pastele|drven[a-z]+ boj|vodene boj|tempera|tempere|plastelin|glinamol|kist_|kistov|~gumic[a-z]* za bris|gumic[ae]_ (skol|bijel|\d)|ljepil|selotejp|sel?otejp|ljepljiv[a-z]+ tr|fascik|registrat|kuvert|omotnic|omot|papir_|papir [a-z]|kolaz|fotokop|pernic|skolsk|ruksak|skare|cestitk|~kalendar|rokovnik|dnevnik|marker|siljil|sestar|ravnal[oa]|trokut|geom|set (geom|lik|red)|karbon|mine_|min[ae] |nalivper|pera_ |redis|spajalic|klamer|paleta sl|kreda|krede|ploca (sk|bij|mag)|torba (sk|dj)|naljepnic|korektur|connect_|spomenar|notes_|post-?it|pap\. dar"),
    ("odjeca", r"majic|carap|car\.|sokn|stopalic|hlac|gacic|gac[ae]_|bokseric|boxer|grudnj|pidz|jakn[ae]|papuc|cipel|tenisic|cizm|haljin|kosulj|potkosulj|tajic|sal_|kap[ae]_|trenirk|dukseric|pulover|sandal|natikac|remen_|rucnik|torb[ae]|hulahop|stramp|bade_|bademant|ogrtac|rukavic|unihop|dokoljen|slip_|tang[ae]_|kombinezon|vesta_|japank|sesir|marama_|neseser|novcanik|kisobran|spavacic|bodi_|pot_ (za|z|m|dj)|m\.? ?bokser|zenske gac|kravat|sjajilo za ob|steznik|traper|bermud"),
    ("tehnika", r"usisavac|televiz|tv_ |slusalic|zvucnik|mobitel|punjac|usb|kabel|lapto|tablet_ (sam|len|a\d)|bluetooth|toster|mikser|blender|glacal|kuhalo|aparat_|susilo|hladnjak|perilica rub|pecnica_? (el|ugr)|friteza|air ?fryer|grijalic|ventilat|klima_|vaga_|pametni sat|mikrovaln|monitor|memorij|daljinsk|anten[ae]|adapter|mis_ (za|bez|opt)|tipkovnic|kamera|kalkulator|radio_|sokovnik|futrola za|zastitno stak|hdmi|filter za usi|miris za us"),
    ("alat", r"cekic|odvij|klijest|busilic|vijak|vijci|cavl|cavao|silikon|kist za|valjak|kit_ |brisac|guma za bic|bicik|kompresor|crijev|grablj|lopat|kanister|letvic|ploc[a-z]+ (ker|osb)|cement|brikete?i?|pelet|ugljen|potpal|rostilj_|sprej|lokot|utikac|uticnic|lakirn|razrjed|lampa|sator|lezalj|suncobran|stolic|stolac|stol_|(rad[a-z.]*) stol|traka_|bandaz|plamenik|~plamenik|pumpa|zica_|kanap|spaga_|spag[ae]|ljestv|pil[ae]_ |skalpel|set alat|~alat_|metar_|skare za z|plin_|kuka_|katanac|~ker?amick|motik|brusn|brus|boja_ (za|un|fas|lazur)|lazur|temeljn|otpirac|agregat|nosac|rasprsivac|prskalica za|kosilic|trimer|fitting|slavin|sifon"),
    ("casopisi", r"roman_|komplet_ (sk|os)|~dnevnik_ list"),
    ("vrt", r"lonac za cv|posuda za cv|bilj[ek]a? |sadn|lukov"),
    ("ciscenje", r"cetk[ae]_|lopatica za smec"),
]

# Raw foods, flavours and brands: only when nothing above fits. The order matters again.
PLAIN = [
    ("pivo", r"ozujsk|karlovack|heineken|osjeck|pan (lag|zlat)|lasko_|union_ (piv|rad)|stella art|corona_|tuborg|staropr|budweis|becks|erdinger|paulaner|ipa_|carlsberg|velebitsk|tomislav_|bavaria|grif_"),
    ("vino", r"grasevin|malvazij|plavac|merlot|cabernet|chardon|teran_|postup_|dingac|posip|rizling|traminac|sauvign|frankovk|prosek|zlahtin|skrlet|muskat_|babic_|rose_ (?=.*\d ?l_)|pinot|syrah|shiraz|zinfan|crljenak|kujundz|debit_|portugizac|marastin|vranac|grk_|stolno (b|c)"),
    ("zestoka", r"badel|stock_|komovic|orahovic|jack dan|johnn|ballant|smirnoff|maraschin|jim beam|williams|gorki list"),
    ("kava", r"jacobs|lavazza|barcaffe|dolce gusto|nespresso|tchibo|minas_|illy_|kapsul.*(lun|esp|inten|caf)|franck (juh|jub|int|cr|esp)"),
    ("caj", r"lipton|pickwick|twining|~kakao|kamilic|nesquik"),
    ("slatki-namazi", r"nutella|krem_|krema? (cok|ljes)"),
    ("orasasti", r"kikirik|kikir_|badem|ljesnj|lj?esnik|orah|oras|indijsk|pistac|sjemenk|sjem\. |~suho voce|sus[a-z.]* (voc|slj|mar|gro|bru|smo|ban|jab|man)|suh[ae][a-z]* (slj|smo|mar|voc|gro|bru)|smokv[ae]_? (suh|sus)|(sljiv|marelic|smokv|brusnic|grozd|jabuk|banan)[a-z]* (sus|suh|kand)|grozdic|datulj|urm[ea]_|suncokret|bucin[ae]? sj|pinjol|studentsk|sezam_|lan_|lanen|chia|mak_|kokos (cips|list)"),
    ("riza", r"grah|heljd|jecam|proso|amarant|soja_|sojin|psenic|leca|kukuruz[a-z]* za kok|prosen|zitn"),
    ("salame", r"zimsk[ae]_|cajna|posebna_|delikates|dalmatin[a-z]+ pan|poli_|narezak|becka_|cekin extra"),
    ("piletina", r"pil[ei][a-z]*|pil\.|pilet|pure[ct][a-z]*|puran|kokos_ (za j|sv|domaca)|zabata[kc]|batak|batac|krilc|krila_|patk[ae]_|patac[ae]|guska_|kokosj[a-z]+ (jet|fil|zab)|koka_"),
    ("meso", r"svinj|svi\.|sv\.? (vra|kar|kos|but|reb|plec|lop|bun|jet|noz|lun|mes)|prasec|junet|junec|jun\.|goved|gov\.|telet|telec|janj|mljeven[a-z]* mes|mes[oa]_|lopatic|karee?_|krmenad|vrat_|rebr|but_|lungic|biftek|ramstek|steak|odojak|kunic|flam_|bubrez|jetr[ae]|mast_ (svi|dom)|potrbus|ossobuc|koljenic|svinjsk"),
    ("zacini", r"papar|origano|bosilj[a-z]* (sus|mlj|\d\d? ?g)|kurkum|cimet|curry|ruzmar|lovor|majcin|kim_|ukusno|maggi|muskat[a-z]+ or|klinc|chil[il]_ (mlj|u|pah)|safran|dumbir_ (mlj|sus)|kopar_ (sus)|sumak|garam"),
    ("secer", r"sol_|morska sol"),
    ("brasno", r"dolcela|dr\.? ?oetker|kokos_ (.*\d ?g)|vanilij"),
    ("konzerve", r"maslin[aei]|krastavc|kiseli_|secerac|sampinjon[ai]? .*\d\d\d/"),
    ("smrznuto-povrce", r"ledo_"),
    ("bomboni", r"zele_|karamel"),
    ("voce", r"jabuk|banan|naranc|limun|mandar|klement|krusk|grozd|bresk|nektarin|marelic|slj?iv|trecnj|tresnj|visnj|jagod|malin|borovnic|kupin|kivi|kiwi|ananas|mango|lubenic|dinj|grejp|avokad|smokv|kaki_|nar_|sipak|limet|pomelo|papaj|kesten|voc[ea]|dunj|rogac|kokos_|marakuj|ribiz|bazg"),
    ("povrce", r"krumpir|mrkv|luk_|luk\.|cesnjak|rajcic|paradajz|krastav|paprik|salat|kupus|zelj|tikvic|patlid|brokul|cvjetac|karfiol|spinat|blitv|poriluk|celer|persin|rotkv|cikl[ae]_|gljiv|samp|bukov|radic|rukol|matovil|endiv|kelj|grasak|mahun|bundev|buc[ae]_|tikv|kukuruz|batat|sparog|repa_|povrc|vlasac|kopar|bosilj|menta|d?j?umbir|ingver|koromac|vrganj|lisicark|bob_|pastrnjak|kineski kup"),
]
# Signs that a word like "jabuka" or "srce" is a pattern or a colour, not food.
NOT_RAW = re.compile(r"\d ?(cm|mm|w|v|den|lit|mah)(?![a-z0-9])|(?<![a-z])fi ?\d|(?<![a-z0-9])(vel|dekor\w*|motiv|dezen|mirisn?\w*|boj[aei]|umjetn\w*|keram\w*|plast\w*|pvc|inox|drven\w*|staklen[aio]|metaln\w*|narukvic\w*|privjes\w*|ogrlic\w*|print|tisak|cvijet|set|sprej|disney|frozen)(?![a-z])")
VOLUME = re.compile(r"\d ?(ml|cl|dl|l)(?![a-z0-9])")
TINY = re.compile(r"(?<![\d.,x])\d{1,2}([.,]\d+)? ?(g|gr|mg)(?![a-z0-9])")
RAW = {"voce", "povrce", "meso", "piletina", "orasasti", "riza", "zacini", "konzerve", "brasno", "secer", "slatki-namazi", "caj"}
AFTER = {"za", "s", "sa", "od", "okus", "okusom", "okusa", "aroma", "aromom", "bez", "miris", "mirisom", "na"}


def _alternatives(p):
    out, depth, cur, esc = [], 0, "", False
    for ch in p:
        if ch == "|" and not depth and not esc:
            out.append(cur)
            cur = ""
            continue
        if not esc:
            depth += (ch in "([") - (ch in ")]")
        esc = ch == "\\" and not esc
        cur += ch
    return out + [cur]


def _regex(p):
    """ "_" is the end of a word; before a letter it is also the start of the next one."""
    return re.compile(re.sub(r"_", r"(?![a-z0-9])", re.sub(r"_(?=[a-z(\[])", r"(?<![a-z0-9])", p)))

def _rule(p):
    """An alternative starts at the start of a word, or anywhere when it begins with "~"."""
    alts = _alternatives(p)
    word = "|".join(x for x in alts if not x.startswith("~"))
    free = "|".join(x[1:] for x in alts if x.startswith("~"))
    parts = ([f"(?<![a-z0-9])(?:{word})"] if word else []) + ([f"(?:{free})"] if free else [])
    return "(?:" + "|".join(parts) + ")"


class _AnyOf:
    """Whether any of thousands of alternatives is in a name. The ones that start with a plain
    letter are tried only at the words that start with that letter (ten times faster)."""

    def __init__(self, patterns):
        by_letter, rest = defaultdict(list), []
        for p in patterns:
            for alt in _alternatives(p):
                plain = re.match(r"[a-z0-9](?![?*{])", alt)
                (by_letter[alt[0]] if plain else rest).append(alt)
        self.by_letter = {ch: _regex("|".join(alts)) for ch, alts in by_letter.items()}
        self.rest = _regex(_rule("|".join(rest))) if rest else None

    def search(self, folded):
        for m in _WORD_START.finditer(folded):
            p = self.by_letter.get(m[0])
            if p and p.match(folded, m.start()):
                return True
        return bool(self.rest and self.rest.search(folded))


_WORD_START = re.compile(r"(?<![a-z0-9])[a-z0-9]")
_FIRST = [(r[0], _regex(_rule(r[1])), _regex(_rule(r[2])) if len(r) > 2 and r[2] else None) for r in SEEN + ODD + FIRST]
_FIRST_ANY = _AnyOf(r[1] for r in SEEN + ODD + FIRST)
_FORMS = _regex("|".join(f"(?P<x{i}>{_rule(r[1])})" for i, r in enumerate(FORMS)))
_PLAIN = [(r[0], _regex(_rule(r[1]))) for r in PLAIN]
_PLAIN_ANY = _regex("|".join(_rule(r[1]) for r in PLAIN))
_LAST = [(r[0], _regex(_rule(r[1]))) for r in LAST]
_WORD_BEFORE = re.compile(r"([a-z]+) +$")

# Makers whose names are words for something else.
_MAKER = re.compile(r"\b(marjan|boso) voce\b|\bcro go\b|\b(bakina kuh)inja\b")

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


@lru_cache(maxsize=4096)   # the chains often write one product the same way
def name_category(folded):
    """Category code of one folded name, or None."""
    folded = _MAKER.sub(lambda m: (m[1] or m[2] or "") + " ", folded)
    if _FIRST_ANY.search(folded):
        for code, p, unless in _FIRST:
            if p.search(folded) and not (unless and unless.search(folded)):
                return code
    for m in _FORMS.finditer(folded):
        before = _WORD_BEFORE.search(folded, 0, m.start())
        if not (before and before.group(1) in AFTER):
            return FORMS[int(m.lastgroup[1:])][0]
    if _PLAIN_ANY.search(folded):
        for code, p in _PLAIN:
            if p.search(folded):
                if code in RAW and NOT_RAW.search(folded):
                    return None
                if code in ("voce", "povrce") and VOLUME.search(folded):
                    return "sokovi" if code == "voce" else None
                if code in ("voce", "povrce", "meso", "piletina") and TINY.search(folded):
                    return None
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
            # A name of only a fruit is often a flavour that another chain writes out ("Mini jagoda").
            votes[c] += (0.35 if c in ("voce", "povrce") else 1) + len(n) / 1000
    if votes:
        return max(votes.items(), key=lambda v: (v[1], v[0]))[0]
    for it in items:
        f = fold(it.category)
        for code, p in FIELD_HINT:
            if f and p.search(f):
                return code
    names = [fold(it.name).replace("_", " ") + " " for it in items]
    return next((code for code, p in _LAST if any(p.search(n) for n in names)), None)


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


# Things where another size is another thing, not a bigger pack of the same.
NO_PACKS = {"igracke", "skola", "kuhinja", "dom", "alat", "odjeca", "vrt", "svijece", "tehnika", "casopisi", "vatromet",
            "pokloni", "bonovi", "duhan"}


def families(reps, items_of, max_ratio=40, cats=None):
    """{product key: family key} for products that exist in 2+ pack sizes.

    A chain that sells both and writes both the same way, apart from the size, is a witness for
    them; a chain that sells both and writes them differently is a witness against. Names that a
    chain uses for two products of the same size (it left the flavour out) count for nothing."""
    cats = cats or {}
    size = {k: r.size for k, r in reps.items() if r.size and not r.weighed and cats.get(k) not in NO_PACKS}
    makers = {k: frozenset().union(*(it.btok for it in items_of[k])) for k in size}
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
        if yes < 1 or yes * 2.5 < common or cats.get(a) != cats.get(b):
            continue
        # Another maker's product under the same plain name; unknown makers need a second witness.
        if not makers[a] & makers[b] and (makers[a] and makers[b] or yes < 2):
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
