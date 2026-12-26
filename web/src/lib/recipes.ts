import { plural } from './format'

// ---------------------------------------------------------------------------
// Ingredients: what each is called in shops, and what must not pass for it
// ---------------------------------------------------------------------------

export type RecipeUnit = 'g' | 'ml' | 'kom' | 'žlica' | 'žličica' | 'režanj'

export interface Item {
  name: string
  /** Typed into the search. */
  q: string
  /** Category codes (catalog.py) it may stand in, the ones it is sometimes sorted into by mistake included. */
  cats: string[]
  /** The folded product name must fit `is` and must not fit `not`. */
  is: RegExp
  not?: RegExp
  /** The usual pack in g or ml (pieces for eggs). */
  pack: number
  /** Grams of one piece, one clove or one spoon. */
  kom?: number
  clove?: number
  spoon?: number
  /** Counted in pieces, not by weight. */
  pieces?: boolean
  fluid?: boolean
  /** Most kitchens have it already. */
  home?: boolean
}

const VEG = ['povrce']
/** Names that only mention the food: snacks, seeds, tools, pet food and ready meals. */
export const NEVER =
  /cips|chips|flips|krek|grickal|bombon|cokol|sladoled|pastet|kasic|djecj|\bsok\b|nektar|sirup|\bcaj\b|\bjuh[aeu]|instant|noodle|sjeme\b|sjem\.|presa |rezac|ribez|ljustac|posud|pribor|daska|igrack|ukras|dekor|magnet|svijec|sapun|sampon|gel za|\bza (macke|pse|kosu|tijelo|lice)|hrana|whiskas|felix|gastro|okus|aroma|namaz|sendvic|sushi/

export const ITEMS = {
  luk: { name: 'Luk', q: 'luk', cats: VEG, is: /^((bio|crveni|zuti|bijeli|ljubicasti|domaci) )*(luk\b|kapula)/, not: /bijeli luk|mlad|przen|susen|prah|granul|kisel|kozjak|poriluk|vlasac/, pack: 1000, kom: 100 },
  cesnjak: { name: 'Češnjak', q: 'češnjak', cats: VEG, is: /^((bio|domaci|crveni) )*cesnjak/, not: /prah|granul|mljev|ulju|pasta|medvj|kruh|umak|susen|preli/, pack: 200, kom: 40, clove: 5 },
  krumpir: { name: 'Krumpir', q: 'krumpir', cats: VEG, is: /^((bio|mladi|bijeli|crveni|zuti|domaci|slavonski|licki) )*krumpir/, not: /slatki|krisk|przen|pomf|pire|smrz|zamrz|mccain|ledo|salat|njok|kuhan|pecen|rostil|kroket/, pack: 2000, kom: 150 },
  mrkva: { name: 'Mrkva', q: 'mrkva', cats: VEG, is: /^(bio |domaca )*mrkva/, not: /kis|rend|riban|grasak|smrz|ledo|salat|kocka/, pack: 1000, kom: 80 },
  paprika: { name: 'Paprika', q: 'paprika', cats: VEG, is: /^((bio|crvena|zelena|zuta|svjeza|domaca) )*paprika/, not: /mlj|slatka|ljut|diml|file|pecen|kis|punj|rez|rola|ocat|octu|zacin|feferon|limen|stakl|cili/, pack: 1000, kom: 150 },
  rajcica: { name: 'Rajčica', q: 'rajčica', cats: VEG, is: /^((bio|svjeza|domaca) )*(rajcica|paradajz)/, not: /cherry|sjeck|pel|pasir|konc|sus|umak|ulju|kocke|pire/, pack: 1000, kom: 120 },
  tikvica: { name: 'Tikvice', q: 'tikvica', cats: VEG, is: /^(bio |mlada )*tikvic/, not: /cvij|kis|smrz|ledo|pecen|rostil/, pack: 1000, kom: 250 },
  poriluk: { name: 'Poriluk', q: 'poriluk', cats: VEG, is: /^(bio )?poriluk/, not: /smrz|ledo|susen/, pack: 600, kom: 200 },
  kupus: { name: 'Svježi kupus', q: 'kupus', cats: VEG, is: /^((bio|bijeli|svjezi|mladi|slatki) )*kupus/, not: /kis|crven|kines|ribanac|salat|punj|rezan/, pack: 1500, kom: 1500 },
  blitva: { name: 'Blitva', q: 'blitva', cats: ['povrce', 'smrznuto-povrce'], is: /blitv/, not: /krumpir|pita|burek|strud/, pack: 500 , kom: 400 },
  gljive: { name: 'Šampinjoni', q: 'šampinjoni', cats: VEG, is: /sampinj/, not: /rezan.*(lim|stak|g\/)|lim\b|stakl|konz|kis|mar[ie]n|ulju|susen|umak|vrhnj|pohan|punj/, pack: 400 },
  limun: { name: 'Limun', q: 'limun', cats: ['voce'], is: /^(bio )?limun\b/, not: /ulje|kisel|koncentr|napit|caj|voda/, pack: 1000, kom: 120 },
  jabuka: { name: 'Jabuke', q: 'jabuka', cats: ['voce'], is: /^((bio|crvena|zelena|domaca) )*jabuk/, not: /ocat|pire|kas|susen|kompot|karton|napit|voda/, pack: 1000, kom: 180 },
  banana: { name: 'Banane', q: 'banana', cats: ['voce'], is: /^(bio )?banan/, not: /susen|napit|mlijek|pire|kas|jogurt/, pack: 1000, kom: 150 },
  sjeckana: { name: 'Sjeckana rajčica iz limenke', q: 'sjeckana rajčica', cats: ['umaci', 'konzerve', 'povrce'], is: /(sjeck|kock|pelat|oguljen).*rajcic|rajcic.*(sjeck|kock|pel|oguljen)|pelat/, not: /ketchup|susen|salsa|bolog|umak/, pack: 400 },
  pasirana: { name: 'Pasirana rajčica', q: 'pasirana rajčica', cats: ['umaci', 'konzerve', 'povrce'], is: /pas+ira|passat|pas+ata/, not: /umak za|bolog|pizz|jabuk/, pack: 600 },
  koncentrat: { name: 'Koncentrat rajčice', q: 'koncentrat rajčice', cats: ['umaci', 'konzerve', 'povrce'], is: /(konc|dvostr).*rajcic|rajcic.*konc|pire.*rajcic/, not: /ketchup|umak/, pack: 200, spoon: 18 },
  grah: { name: 'Grah iz limenke', q: 'grah', cats: ['konzerve', 'riza', 'povrce'], is: /\bgrah\b(?=.*(lim|konz|stakl|kuhan|steril|bonduel|podravk|\d ?g? ?\/ ?\d))/, not: /zapec|umak|mes[oa]|kobas|tun[aeo]|salat|cil[il]|chil|varivo|rebr|slanin|mahun/, pack: 600 },
  kukuruz: { name: 'Kukuruz šećerac', q: 'kukuruz šećerac', cats: ['konzerve', 'povrce'], is: /kukuruz|secerac/, not: /kokic|bras|griz|klip|salat|mjes|tun|smrz|ledo|mini|mlad/, pack: 300 },
  grasak: { name: 'Grašak', q: 'grašak', cats: ['smrznuto-povrce', 'povrce', 'konzerve'], is: /grasak/, not: /mrk|sus|varivo|pire|ljuste|mjes/, pack: 450 },
  leca: { name: 'Leća', q: 'leća', cats: ['riza'], is: /\blec[ae]\b/, not: /salat|varivo|tjest|burger|kuhan|lim/, pack: 500 },
  riza: { name: 'Riža', q: 'riža', cats: ['riza'], is: /\briza\b/, not: /smed|crna|crven|divlj|mlijek|napit|bras|mediter|ben'?s|salat|puhan|kolac|gotov|meksi|indij|povrc|gljiv|pahulj/, pack: 1000 },
  tjestenina: { name: 'Kratka tjestenina', q: 'tjestenina', cats: ['tjestenina'], is: /penne|fus+il|makaron|rigat|puzic|spiral|farfal|leptir|svrdl|tortiglion/, not: /drvo|metal|beton|\bset\b|lasag|lazan|punj|pecurk|spinat|sir\b|umak|bez glut|bolog|leca|slanut|integ|protein|pirov|heljd|razen|baby|bebe/, pack: 500 },
  spageti: { name: 'Špageti', q: 'špageti', cats: ['tjestenina'], is: /spag+h?et/, not: /umak|bolog|bez glut|sipin|carbon|konjac|rajcic|sir\b|integ|protein|pirov|heljd|razen/, pack: 500 },
  krpice: { name: 'Tjestenina krpice', q: 'krpice', cats: ['tjestenina', 'juhe'], is: /krpic/, not: /jusn|za juh|spuzv|mikro|zelje|kupus/, pack: 500 },
  palenta: { name: 'Palenta', q: 'palenta', cats: ['brasno'], is: /palent|\bpura\b/, not: /sir|vrganj|tartuf|gotov|zganc.*mjes/, pack: 500 },
  zobene: { name: 'Zobene pahuljice', q: 'zobene pahuljice', cats: ['pahuljice'], is: /zob.*pahulj|pahulj.*zob/, not: /voc|\bmed|protein|jagod|kakao|orasc|banan/, pack: 500 },
  brasno: { name: 'Glatko brašno', q: 'brašno glatko', cats: ['brasno'], is: /brasno/, not: /kukuruz|raz\b|razen|integr|heljd|riz|zob|badem|kokos|glut|pirov|mjes|smjes|pizz|palacin|fritul|protein|punozrn|graham|jecam|ostr/, pack: 1000, spoon: 10, home: true },
  mlijeko: { name: 'Mlijeko', q: 'mlijeko', cats: ['mlijeko'], is: /mlijek/, not: /kisel|prah|kondenz|koncen|tijel|sunc|lakt|kakao|riz[aei]|protein|kozj|ovcj|sojin|zoben|badem|kokos|banan|jagod|vanil|\bsir|junior|kava|shake|krav.*bez/, pack: 1000, fluid: true },
  jaja: { name: 'Jaja', q: 'jaja', cats: ['jaja'], is: /\bjaj[ae]\b/, not: /boj[ae]|prepel|kinder|iznen|tijest|tjest|rez|bjelanj|kuhan|majonez|naljep|mutil|press|uskr|cm\b|kosar|pvc|plas|tekuc/, pack: 10, pieces: true },
  maslac: { name: 'Maslac', q: 'maslac', cats: ['maslac'], is: /^([a-z']+ ){0,2}maslac\b/, not: /kikirik|cesnj|kakao|badem|zacin|ghee|\bs maslac|lakt|\b(10|20) ?g/, pack: 250, spoon: 14 },
  kiselo: { name: 'Kiselo vrhnje', q: 'kiselo vrhnje', cats: ['vrhnje', 'jogurt'], is: /kis[a-z.]* vrh|vrh[a-z.]* kis/, not: /umak|lakt|soj/, pack: 400, spoon: 20 },
  vrhnje: { name: 'Vrhnje za kuhanje', q: 'vrhnje za kuhanje', cats: ['vrhnje'], is: /vrhnj.*kuh/, not: /soj|zob|bilj|lakt|gljiv|sir/, pack: 400, fluid: true },
  gauda: { name: 'Polutvrdi sir', q: 'sir gouda', cats: ['sir'], is: /goud|gaud|edam|trapist/, not: /dimlj|topljen|burger|kumin|tartuf|bilj|kozj/, pack: 300 },
  ribani: { name: 'Ribani sir', q: 'ribani sir', cats: ['sir'], is: /riban|naribani/, not: /ribanac|bilj|pizz.*mix/, pack: 100, spoon: 6 },
  svjezi: { name: 'Svježi sir', q: 'svježi sir', cats: ['sir', 'vrhnje'], is: /svjez.*\bsir\b|\bsir\b.*(svj|posni)/, not: /\bmix|vrhnj|zrnat|krem|voc|vanil|zacin|persin|vlas|mocar|mozz/, pack: 500 },
  mljeveno: { name: 'Mljeveno meso', q: 'mljeveno meso', cats: ['meso'], is: /mljev.*(meso|mes\.)|(meso|mes\.).*mljev/, not: /zacin|mjes.*za|pure[ct]|pilec|bilj|soj|lasag|umak/, pack: 500 },
  svinjetina: { name: 'Svinjska lopatica', q: 'svinjska lopatica', cats: ['meso', 'alat'], is: /svinj.*lopatic|lopatic.*svinj/, not: /sjecen|junec|junet|tele|janj|pure|suh|diml|kuhan|narez|konz|marin|pecen|cvij|snijeg|drv|plas/, pack: 1000 },
  junetina: { name: 'Junetina za gulaš', q: 'junetina', cats: ['meso'], is: /(junet|junec|junece).*(gulas|lopat|vrat|but|rame|ples|bez kos|kock)|(gulas|vrat|lopat).*jun/, not: /mljev|burger|cevap|pljes|jetr|konz|suh|umak|pastrm|steak|odrez/, pack: 1000 },
  batak: { name: 'Pileći bataci ili zabataci', q: 'pileći batak', cats: ['piletina'], is: /pil.*(batak|batac|zabata)|(batak|batac|zabata).*pil/, not: /pure|smrz|diml|kriln|\bmar\b|marin|panir|pecen|snack|rostil|grill|zacin|kuhan/, pack: 1000 },
  prsa: { name: 'Pileća prsa bez kosti', q: 'pileća prsa', cats: ['piletina'], is: /pil.*(prsa|file)|(prsa|file).*pil/, not: /pure|diml|narez|suh|panir|pohan|pecen|papr|zacin|marin|kuhan|salam|toast|tost|s ?&|grill|fit|delik|medalj|zabat|batak|fileti/, pack: 600 },
  kobasica: { name: 'Kranjska kobasica ili češnjovka', q: 'kranjska kobasica', cats: ['kobasice', 'salame'], is: /kranjsk|cesnjov/, not: /salam|bilj|hrenov/, pack: 350 },
  tuna: { name: 'Tuna u ulju', q: 'tuna', cats: ['riblje-konzerve'], is: /\btun[ae]\b|tunj/, not: /salat|mace|umak|rajcic|povrc|steak|odrez|meksi|grah|kukuruz|tartar|hot\b|cili|limun|vlastit|salam/, pack: 160 },
  oslic: { name: 'Oslić', q: 'oslić', cats: ['riba'], is: /oslic/, not: /pan|pohan|stap|burger|umak/, pack: 600 },
  kruh: { name: 'Kruh', q: 'kruh', cats: ['kruh'], is: /\bkruh\b/, not: /mrvic|pekac|glut|prepec|hrsk|pita|dvop|smjes|bras|posuda|kutij|vrec|proja/, pack: 600 },
  dzem: { name: 'Džem', q: 'džem', cats: ['slatki-namazi'], is: /\bdzem|marmel|pekmez/, not: /croiss|krafn|keks|kolac|\b(20|25|28|30) ?g/, pack: 450 },
  mljevenaPaprika: { name: 'Mljevena slatka paprika', q: 'paprika slatka mljevena', cats: ['zacini', 'povrce'], is: /paprik.*(mlj|slat)|(mlj|slat).*paprik/, not: /ljut|dim|kis|file|stakl/, pack: 100, spoon: 8, home: true },
  lovor: { name: 'Lovorov list', q: 'lovor', cats: ['zacini'], is: /lovor/, not: /sadn|ulje/, pack: 10, home: true },
  origano: { name: 'Origano', q: 'origano', cats: ['zacini'], is: /origano/, not: /ulje|umak|lonc|svjez/, pack: 10, spoon: 3, home: true },
  secer: { name: 'Šećer', q: 'šećer', cats: ['secer'], is: /secer/, not: /vanil|zelir|prah|smed|kock|trs|bez|vrecic|gel|stevi|kokos|breze|\b\d+\/1/, pack: 1000, spoon: 13, home: true },
  ulje: { name: 'Suncokretovo ulje', q: 'suncokretovo ulje', cats: ['ulje'], is: /suncok.*ulj|ulj.*suncok/, not: /tuna|sardin|oleins|bio\b|hladno/, pack: 1000, spoon: 14, fluid: true, home: true },
  maslinovo: { name: 'Maslinovo ulje', q: 'maslinovo ulje', cats: ['ulje'], is: /maslinov/, not: /tartuf|cili|limun|komin|sprej|bosilj|cesnj/, pack: 500, spoon: 14, fluid: true, home: true },
  ocat: { name: 'Ocat', q: 'ocat', cats: ['ulje'], is: /ocat/, not: /balzam|aceto|cisc|malin|riz/, pack: 1000, spoon: 15, fluid: true, home: true },
  sol: { name: 'Sol', q: 'sol', cats: ['secer'], is: /\bsol\b/, not: /tablet|peril|kupk|cvijet|zacin|himal|nitrit|limun|posip/, pack: 1000, home: true },
  papar: { name: 'Papar', q: 'papar', cats: ['zacini'], is: /^(zacin )?papar|papar (crni|mlj)/, not: /limun|zrn|mlin|bijeli|zelen|sarena/, pack: 25, home: true },
} satisfies Record<string, Item>

export type ItemId = keyof typeof ITEMS
export const itemOf = (id: ItemId): Item => ITEMS[id]

// ---------------------------------------------------------------------------
// Dishes
// ---------------------------------------------------------------------------

/** Amount null = to taste. */
export type Ingredient = [item: ItemId, amount: number | null, unit?: RecipeUnit]

export interface Recipe {
  id: string
  name: string
  about: string
  minutes: number
  /** What it holds besides vegetables, eggs and dairy. */
  has: 'meso' | 'riba' | null
  /** Mild, with nothing hard to chew: children usually like it. */
  kids?: true
  /** Breakfast or dessert: not proposed as the meal of a day. */
  small?: true
  /** For PORTIONS people. */
  ingredients: Ingredient[]
  steps: string[]
}

export const PORTIONS = 4
export const MAX_PORTIONS = 8

export const RECIPES: Recipe[] = [
  {
    id: 'varivo-od-graha',
    name: 'Varivo od graha i kobasice',
    about: 'Gusto varivo iz jednog lonca, s grahom iz limenke pa nema namakanja.',
    minutes: 45,
    has: 'meso',
    ingredients: [['grah', 800, 'g'], ['kobasica', 350, 'g'], ['krumpir', 2, 'kom'], ['mrkva', 2, 'kom'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['koncentrat', 1, 'žlica'], ['ulje', 2, 'žlica'], ['mljevenaPaprika', 1, 'žličica'], ['lovor', null], ['sol', null], ['papar', null]],
    steps: [
      'Luk i češnjak nasjeckajte. Mrkvu, krumpir i kobasicu narežite na manje komade.',
      'Na ulju popržite luk dok ne omekša, pa dodajte kobasicu i mrkvu i pržite još 5 minuta.',
      'Maknite lonac s vatre, umiješajte češnjak, mljevenu papriku i koncentrat rajčice.',
      'Dodajte krumpir i lovorov list, ulijte oko 1 litru vode i kuhajte 20 minuta.',
      'Grah ocijedite i isperite, dodajte ga u lonac i kuhajte još 10 minuta.',
      'Nekoliko zrna graha zgnječite uz rub lonca da se varivo zgusne. Posolite i popaprite.',
    ],
  },
  {
    id: 'punjene-paprike',
    name: 'Punjene paprike',
    about: 'Paprike s mljevenim mesom i rižom u umaku od rajčice, još bolje sutradan.',
    minutes: 100,
    has: 'meso',
    ingredients: [['paprika', 8, 'kom'], ['mljeveno', 500, 'g'], ['riza', 100, 'g'], ['pasirana', 700, 'g'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['jaja', 1, 'kom'], ['brasno', 1, 'žlica'], ['ulje', 2, 'žlica'], ['secer', 1, 'žličica'], ['mljevenaPaprika', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Paprikama odrežite vrh i očistite sjemenke. Luk i češnjak sitno nasjeckajte.',
      'Pomiješajte mljeveno meso, opranu sirovu rižu, luk, češnjak, jaje, mljevenu papriku, sol i papar. Zatim dobro operite ruke.',
      'Napunite paprike, ali ne do vrha, jer riža kuhanjem naraste.',
      'U širokom loncu na ulju kratko popržite brašno, pa ulijte pasiranu rajčicu i oko 7 decilitara vode. Dodajte šećer i sol i promiješajte da nema grudica.',
      'Složite paprike u umak, poklopite i kuhajte na laganoj vatri oko 70 minuta. Lonac povremeno protresite.',
      'Prerežite jednu papriku: meso u sredini mora biti kuhano, bez ružičastih dijelova, a riža mekana.',
    ],
  },
  {
    id: 'pasta-s-tunom',
    name: 'Tjestenina s tunom',
    about: 'Večera iz ostave: tuna, rajčica i tjestenina.',
    minutes: 20,
    has: 'riba',
    ingredients: [['tjestenina', 400, 'g'], ['tuna', 320, 'g'], ['sjeckana', 400, 'g'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['maslinovo', 2, 'žlica'], ['origano', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Zakuhajte veliki lonac slane vode i skuhajte tjesteninu prema uputi na pakiranju.',
      'Luk i češnjak nasjeckajte. Luk popržite na ulju dok ne omekša, na kraju dodajte češnjak.',
      'Dodajte sjeckanu rajčicu i origano i kuhajte 8 minuta.',
      'Umiješajte ocijeđenu tunu i samo je zagrijte. Posolite i popaprite.',
      'Ocijedite tjesteninu, ali sačuvajte šalicu vode od kuhanja.',
      'Pomiješajte tjesteninu i umak. Ako je pregusto, dodajte malo sačuvane vode.',
    ],
  },
  {
    id: 'pileci-rizoto',
    name: 'Pileći rižoto s povrćem',
    about: 'Riža, piletina i povrće u jednoj tavi, dovoljno i za sutrašnji ručak.',
    minutes: 45,
    has: 'meso',
    kids: true,
    ingredients: [['prsa', 500, 'g'], ['riza', 300, 'g'], ['grasak', 200, 'g'], ['mrkva', 2, 'kom'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['ribani', 40, 'g'], ['ulje', 2, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Piletinu narežite na male kocke, a zatim operite dasku, nož i ruke. Luk, češnjak i mrkvu sitno nasjeckajte.',
      'Na ulju popržite piletinu sa svih strana dok ne posvijetli i malo ne porumeni.',
      'Dodajte luk i mrkvu i pržite 5 minuta, pa dodajte češnjak i rižu i miješajte 1 minutu.',
      'Ulijevajte vruću vodu malo po malo, ukupno oko 1 litru, i miješajte. Novu vodu dodajte kad riža upije prethodnu.',
      'Nakon 12 minuta dodajte grašak i kuhajte još 6 do 8 minuta, dok riža ne omekša, a piletina ne bude posve kuhana.',
      'Maknite s vatre, umiješajte ribani sir, posolite i popaprite.',
    ],
  },
  {
    id: 'krumpir-paprikas',
    name: 'Krumpir paprikaš s vrhnjem',
    about: 'Krumpir u gustom umaku od paprike, s kiselim vrhnjem na kraju.',
    minutes: 45,
    has: null,
    ingredients: [['krumpir', 1000, 'g'], ['luk', 2, 'kom'], ['paprika', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['kiselo', 200, 'g'], ['brasno', 1, 'žlica'], ['ulje', 3, 'žlica'], ['mljevenaPaprika', 1, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Krumpir ogulite i narežite na kocke. Luk, papriku i češnjak nasjeckajte.',
      'Na ulju polako pržite luk i papriku oko 10 minuta, dok ne omekšaju.',
      'Maknite s vatre i umiješajte češnjak i mljevenu papriku, da paprika ne zagori.',
      'Dodajte krumpir i toliko vode da ga jedva prekrije. Posolite i kuhajte oko 25 minuta.',
      'Vrhnje razmutite s brašnom i nekoliko žlica vruće tekućine iz lonca, pa ulijte u paprikaš.',
      'Kuhajte još 3 minute na laganoj vatri i popaprite.',
    ],
  },
  {
    id: 'spageti-sa-salsom',
    name: 'Špageti sa šalšom',
    about: 'Jednostavan umak od rajčice i češnjaka, ručak iz ostave za cijelu obitelj.',
    minutes: 25,
    has: null,
    kids: true,
    ingredients: [['spageti', 400, 'g'], ['pasirana', 600, 'g'], ['luk', 1, 'kom'], ['cesnjak', 3, 'režanj'], ['ribani', 40, 'g'], ['maslinovo', 3, 'žlica'], ['secer', 1, 'žličica'], ['origano', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Luk i češnjak sitno nasjeckajte.',
      'Na ulju polako popržite luk dok ne omekša, dodajte češnjak i miješajte pola minute.',
      'Ulijte pasiranu rajčicu, dodajte šećer, origano i sol i kuhajte 15 minuta na laganoj vatri.',
      'Za to vrijeme skuhajte špagete u slanoj vodi prema uputi na pakiranju.',
      'Ocijedite špagete, pomiješajte ih s umakom, popaprite i pospite ribanim sirom.',
    ],
  },
  {
    id: 'palacinke',
    name: 'Palačinke s džemom',
    about: 'Tanke palačinke za desert ili večeru, oko 12 komada.',
    minutes: 40,
    has: null,
    kids: true,
    small: true,
    ingredients: [['brasno', 250, 'g'], ['mlijeko', 500, 'ml'], ['jaja', 2, 'kom'], ['dzem', 200, 'g'], ['ulje', 3, 'žlica'], ['secer', 1, 'žlica'], ['sol', null]],
    steps: [
      'Razmutite jaja, šećer, prstohvat soli i polovicu mlijeka.',
      'Postupno umiješajte brašno da nema grudica, pa dodajte ostatak mlijeka, 1 decilitar vode i 1 žlicu ulja.',
      'Ostavite smjesu 15 minuta da odstoji.',
      'Tavu dobro zagrijte i premažite s malo ulja. Ulijte malo smjese i brzo je razlijte po cijelom dnu.',
      'Pecite oko 1 minutu, okrenite i pecite još pola minute, dok obje strane ne dobiju zlatne točke.',
      'Premažite džemom i zarolajte.',
    ],
  },
  {
    id: 'juha-od-rajcice',
    name: 'Juha od rajčice s rižom',
    about: 'Topla juha od onoga što se obično nađe u ostavi.',
    minutes: 25,
    has: null,
    kids: true,
    ingredients: [['pasirana', 700, 'g'], ['riza', 80, 'g'], ['luk', 1, 'kom'], ['mrkva', 1, 'kom'], ['ulje', 2, 'žlica'], ['secer', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Luk sitno nasjeckajte, a mrkvu naribajte.',
      'Popržite ih na ulju oko 5 minuta, dok ne omekšaju.',
      'Ulijte pasiranu rajčicu i 8 decilitara vode, dodajte šećer i sol i zakuhajte.',
      'Dodajte rižu i kuhajte oko 15 minuta, dok ne omekša. Povremeno promiješajte da se ne uhvati za dno.',
      'Popaprite. Ako je juha pregusta, dodajte malo vruće vode.',
    ],
  },
  {
    id: 'sataras',
    name: 'Sataraš s jajima',
    about: 'Paprika, rajčica i luk pirjani dok ne puste sok, s jajima na kraju.',
    minutes: 35,
    has: null,
    ingredients: [['paprika', 5, 'kom'], ['rajcica', 4, 'kom'], ['luk', 2, 'kom'], ['cesnjak', 1, 'režanj'], ['jaja', 4, 'kom'], ['kruh', 400, 'g'], ['ulje', 3, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Luk i papriku narežite na trakice, rajčicu na kocke, a češnjak nasjeckajte.',
      'Na ulju popržite luk oko 5 minuta, dodajte papriku i pržite još 10 minuta.',
      'Dodajte rajčicu, češnjak i sol i pirjajte oko 10 minuta, dok se sok ne zgusne.',
      'Jaja razmutite, prelijte preko povrća i miješajte dok se posve ne stisnu.',
      'Popaprite i poslužite s kruhom.',
    ],
  },
  {
    id: 'piletina-s-krumpirom',
    name: 'Pečena piletina s krumpirom',
    about: 'Sve ide u jedan lim, a pećnica odradi posao.',
    minutes: 80,
    has: 'meso',
    ingredients: [['batak', 1200, 'g'], ['krumpir', 1000, 'g'], ['luk', 2, 'kom'], ['cesnjak', 4, 'režanj'], ['ulje', 4, 'žlica'], ['mljevenaPaprika', 1, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Pećnicu zagrijte na 200 °C. Piletinu osušite papirnatim ručnikom, nemojte je prati, jer voda raznosi bakterije po kuhinji.',
      'Krumpir i luk narežite na kriške. Pomiješajte ih u limu s polovicom ulja, soli i paprom.',
      'Piletinu natrljajte ostatkom ulja, mljevenom paprikom, soli i nasjeckanim češnjakom, pa je složite na krumpir. Operite ruke.',
      'Pecite oko 60 minuta. Nakon pola sata krumpir promiješajte, a piletinu prelijte sokom iz lima.',
      'Zarežite najdeblji komad do kosti: sok mora biti bistar, a meso bez ružičastih dijelova. Ako imate termometar, u sredini treba biti najmanje 75 °C.',
      'Ostavite 5 minuta da odstoji, pa poslužite.',
    ],
  },
  {
    id: 'zapecena-tjestenina',
    name: 'Zapečena tjestenina sa sirom',
    about: 'Hrskava odozgo, kremasta iznutra, dobra i za ostatke iz hladnjaka.',
    minutes: 50,
    has: null,
    kids: true,
    ingredients: [['tjestenina', 400, 'g'], ['gauda', 250, 'g'], ['kiselo', 400, 'g'], ['jaja', 3, 'kom'], ['mlijeko', 200, 'ml'], ['ulje', 1, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Pećnicu zagrijte na 200 °C. Sir naribajte.',
      'Tjesteninu kuhajte u slanoj vodi 2 minute kraće nego što piše na pakiranju, pa je ocijedite.',
      'Razmutite jaja, vrhnje i mlijeko, posolite i popaprite.',
      'Posudu za pećnicu premažite uljem. Pomiješajte tjesteninu, preljev i dvije trećine sira i sve istresite u posudu.',
      'Pospite ostatkom sira i pecite oko 30 minuta, dok preljev nije posve čvrst, a sir zlatan.',
    ],
  },
  {
    id: 'oslic-s-blitvom',
    name: 'Oslić s blitvom i krumpirom',
    about: 'Riba iz tave uz blitvu i krumpir s češnjakom, kao na moru.',
    minutes: 40,
    has: 'riba',
    ingredients: [['oslic', 600, 'g'], ['blitva', 800, 'g'], ['krumpir', 600, 'g'], ['cesnjak', 4, 'režanj'], ['limun', 1, 'kom'], ['brasno', 3, 'žlica'], ['maslinovo', 5, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Smrznutu ribu odmrznite u hladnjaku preko noći. Ribu osušite papirnatim ručnikom i posolite.',
      'Krumpir narežite na kocke i kuhajte u slanoj vodi 10 minuta. Dodajte opranu i narezanu blitvu i kuhajte još 5 minuta, pa ocijedite.',
      'Na polovici ulja kratko zagrijte nasjeckani češnjak, dodajte blitvu i krumpir i miješajte 3 minute. Posolite.',
      'Ribu uvaljajte u brašno i otresite višak.',
      'Pržite je na ostatku ulja 3 do 4 minute sa svake strane. Gotova je kad je cijela bijela i lako se listaju komadi.',
      'Popaprite i poslužite s kriškama limuna.',
    ],
  },
  {
    id: 'cobanac',
    name: 'Jednostavni čobanac',
    about: 'Dvije vrste mesa, puno luka i paprike, a lonac kuha gotovo sam.',
    minutes: 150,
    has: 'meso',
    ingredients: [['junetina', 500, 'g'], ['svinjetina', 500, 'g'], ['luk', 5, 'kom'], ['krumpir', 3, 'kom'], ['mrkva', 2, 'kom'], ['cesnjak', 3, 'režanj'], ['koncentrat', 2, 'žlica'], ['mljevenaPaprika', 2, 'žlica'], ['ulje', 3, 'žlica'], ['lovor', null], ['sol', null], ['papar', null]],
    steps: [
      'Meso narežite na kocke. Luk nasjeckajte, a mrkvu, krumpir i češnjak narežite.',
      'Na ulju polako pržite luk oko 15 minuta, dok ne postane mekan i zlatan.',
      'Dodajte junetinu, posolite i pržite 10 minuta, pa maknite s vatre i umiješajte mljevenu papriku i koncentrat.',
      'Dodajte mrkvu, češnjak i lovorov list, ulijte vodu da prekrije meso i kuhajte poklopljeno 45 minuta na laganoj vatri.',
      'Dodajte svinjetinu i kuhajte još 40 minuta. Vodu dolijevajte po potrebi.',
      'Dodajte krumpir i kuhajte još oko 25 minuta, dok meso i krumpir nisu posve mekani. Popaprite.',
    ],
  },
  {
    id: 'salata-tuna-grah',
    name: 'Salata od tune i graha',
    about: 'Bez kuhanja, za ručak na poslu ili vruć dan.',
    minutes: 10,
    has: 'riba',
    ingredients: [['tuna', 320, 'g'], ['grah', 800, 'g'], ['kukuruz', 280, 'g'], ['rajcica', 2, 'kom'], ['luk', 1, 'kom'], ['maslinovo', 3, 'žlica'], ['ocat', 2, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Grah i kukuruz ocijedite i isperite hladnom vodom.',
      'Luk narežite na tanke ploške, a rajčicu na kocke.',
      'Sve pomiješajte u velikoj zdjeli i dodajte ocijeđenu tunu.',
      'Začinite uljem, octom, soli i paprom. Ako ne jedete odmah, držite salatu u hladnjaku i pojedite je idući dan.',
    ],
  },
  {
    id: 'zobena-kasa',
    name: 'Zobena kaša s voćem',
    about: 'Topao doručak od nekoliko sastojaka, zasladite je po želji.',
    minutes: 10,
    has: null,
    kids: true,
    small: true,
    ingredients: [['zobene', 200, 'g'], ['mlijeko', 800, 'ml'], ['banana', 2, 'kom'], ['jabuka', 1, 'kom'], ['secer', 1, 'žlica'], ['sol', null]],
    steps: [
      'Pahuljice, mlijeko i prstohvat soli stavite u lonac i polako zakuhajte.',
      'Kuhajte 5 minuta na laganoj vatri i miješajte da ne zagori.',
      'Jabuku naribajte, bananu narežite.',
      'Kašu maknite s vatre, umiješajte jabuku i šećer, a bananu stavite na vrh.',
    ],
  },
  {
    id: 'spageti-s-mesom',
    name: 'Špageti s mesnim umakom',
    about: 'Umak s mljevenim mesom i rajčicom koji se može i zamrznuti.',
    minutes: 50,
    has: 'meso',
    kids: true,
    ingredients: [['spageti', 400, 'g'], ['mljeveno', 500, 'g'], ['pasirana', 700, 'g'], ['luk', 1, 'kom'], ['mrkva', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['ribani', 40, 'g'], ['ulje', 2, 'žlica'], ['origano', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Luk i češnjak sitno nasjeckajte, a mrkvu naribajte.',
      'Na ulju popržite luk i mrkvu oko 5 minuta.',
      'Dodajte mljeveno meso, usitnite ga kuhačom i pržite dok više nema ružičastih dijelova.',
      'Dodajte češnjak, origano i pasiranu rajčicu, posolite i kuhajte 30 minuta na laganoj vatri.',
      'Pred kraj skuhajte špagete u slanoj vodi prema uputi na pakiranju i ocijedite ih.',
      'Prelijte ih umakom, popaprite i pospite ribanim sirom.',
    ],
  },
  {
    id: 'krpice-sa-zeljem',
    name: 'Krpice sa zeljem',
    about: 'Slatkasti prženi kupus i tjestenina, starinski ručak bez mesa.',
    minutes: 45,
    has: null,
    ingredients: [['krpice', 400, 'g'], ['kupus', 800, 'g'], ['luk', 1, 'kom'], ['ulje', 4, 'žlica'], ['secer', 1, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Kupus narežite na male kvadratiće, posolite ga i ostavite 10 minuta. Luk nasjeckajte.',
      'Na ulju otopite šećer dok ne postane svijetlosmeđ, pa odmah dodajte luk i miješajte 2 minute.',
      'Kupus iscijedite rukama i dodajte luku. Pirjajte oko 25 minuta i dolijte malo vode ako se lijepi.',
      'Krpice skuhajte u slanoj vodi prema uputi na pakiranju i ocijedite.',
      'Pomiješajte krpice i kupus, obilno popaprite i pržite zajedno još 2 minute.',
    ],
  },
  {
    id: 'varivo-od-lece',
    name: 'Varivo od leće',
    about: 'Leća se ne namače, pa je varivo na stolu za manje od sata.',
    minutes: 45,
    has: null,
    ingredients: [['leca', 300, 'g'], ['mrkva', 2, 'kom'], ['krumpir', 2, 'kom'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['koncentrat', 1, 'žlica'], ['ulje', 2, 'žlica'], ['ocat', 1, 'žlica'], ['mljevenaPaprika', 1, 'žličica'], ['lovor', null], ['sol', null], ['papar', null]],
    steps: [
      'Leću isperite u cjedilu. Luk i češnjak nasjeckajte, a mrkvu i krumpir narežite na kockice.',
      'Na ulju popržite luk i mrkvu oko 5 minuta.',
      'Umiješajte češnjak, mljevenu papriku i koncentrat, pa dodajte leću, krumpir i lovorov list.',
      'Ulijte oko 1,2 litre vode i kuhajte 30 minuta, dok leća ne omekša.',
      'Posolite tek na kraju, popaprite i umiješajte ocat.',
    ],
  },
  {
    id: 'juha-od-poriluka',
    name: 'Krem juha od poriluka i krumpira',
    about: 'Kremasta juha od samo dvije vrste povrća.',
    minutes: 35,
    has: null,
    ingredients: [['poriluk', 2, 'kom'], ['krumpir', 500, 'g'], ['vrhnje', 100, 'ml'], ['maslac', 1, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Poriluk uzdužno prerežite, dobro isperite od zemlje i narežite. Krumpir ogulite i narežite na kocke.',
      'Na maslacu pirjajte poriluk oko 5 minuta, ali neka ne posmeđi.',
      'Dodajte krumpir i 1 litru vode, posolite i kuhajte 20 minuta.',
      'Juhu usitnite štapnim mikserom, a ako ga nemate, krumpir zgnječite u loncu.',
      'Umiješajte vrhnje, zagrijte bez vrenja i popaprite.',
    ],
  },
  {
    id: 'rizoto-s-gljivama',
    name: 'Rižoto sa šampinjonima',
    about: 'Kremast rižoto od obične riže, tajna je u miješanju.',
    minutes: 40,
    has: null,
    ingredients: [['riza', 320, 'g'], ['gljive', 400, 'g'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['ribani', 50, 'g'], ['maslac', 2, 'žlica'], ['ulje', 2, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Šampinjone narežite na listiće, luk i češnjak nasjeckajte. Zagrijte 1,2 litre vode.',
      'Na ulju pržite šampinjone na jakoj vatri dok im ne ispari voda i ne porumene, pa ih izvadite.',
      'U istoj posudi popržite luk, dodajte češnjak i rižu i miješajte 1 minutu.',
      'Dolijevajte vruću vodu malo po malo i miješajte oko 18 minuta, dok riža ne omekša.',
      'Vratite šampinjone, umiješajte maslac i sir, posolite i popaprite. Poslužite odmah.',
    ],
  },
  {
    id: 'palenta-sa-sirom',
    name: 'Palenta sa svježim sirom i vrhnjem',
    about: 'Vruća palenta i hladan sir, večera od četiri sastojka.',
    minutes: 15,
    has: null,
    kids: true,
    ingredients: [['palenta', 300, 'g'], ['svjezi', 400, 'g'], ['kiselo', 200, 'g'], ['maslac', 1, 'žlica'], ['sol', null]],
    steps: [
      'Zakuhajte 1,2 litre slane vode.',
      'Palentu usipavajte polako i stalno miješajte pjenjačom da nema grudica.',
      'Kuhajte na laganoj vatri onoliko koliko piše na pakiranju i pazite, jer vruća palenta prska.',
      'Umiješajte maslac, pa palentu rasporedite u tanjure i na nju stavite sir i vrhnje.',
    ],
  },
  {
    id: 'przene-snite',
    name: 'Pržene šnite',
    about: 'Kruh od jučer umočen u jaja i mlijeko, za doručak ili brzu večeru.',
    minutes: 20,
    has: null,
    kids: true,
    ingredients: [['kruh', 400, 'g'], ['jaja', 4, 'kom'], ['mlijeko', 200, 'ml'], ['ulje', 5, 'žlica'], ['sol', null]],
    steps: [
      'Kruh narežite na kriške debele oko prsta.',
      'U dubokom tanjuru razmutite jaja, mlijeko i prstohvat soli.',
      'Kriške kratko umočite s obje strane i pustite da se višak ocijedi.',
      'Pržite ih na zagrijanom ulju 2 do 3 minute sa svake strane, dok ne porumene, a jaje se posve ne stisne.',
      'Odložite na papirnati ručnik. Poslužite slane ili uz džem.',
    ],
  },
  {
    id: 'fritaja-s-tikvicama',
    name: 'Fritaja s tikvicama i sirom',
    about: 'Jaja, tikvice i malo sira u jednoj tavi.',
    minutes: 20,
    has: null,
    ingredients: [['jaja', 8, 'kom'], ['tikvica', 2, 'kom'], ['luk', 1, 'kom'], ['gauda', 100, 'g'], ['ulje', 2, 'žlica'], ['sol', null], ['papar', null]],
    steps: [
      'Tikvice narežite na tanke ploške, luk nasjeckajte, a sir naribajte.',
      'Na ulju popržite luk i tikvice oko 8 minuta, dok ne omekšaju i ne porumene.',
      'Jaja razmutite, posolite i popaprite, pa ih prelijte preko povrća.',
      'Pospite sirom, poklopite i pecite na laganoj vatri 5 do 7 minuta, dok se jaja i na vrhu posve ne stisnu.',
    ],
  },
  {
    id: 'piletina-u-vrhnju',
    name: 'Piletina u umaku od vrhnja',
    about: 'Mekana piletina s blagim umakom, uz rižu.',
    minutes: 35,
    has: 'meso',
    kids: true,
    ingredients: [['prsa', 600, 'g'], ['riza', 250, 'g'], ['vrhnje', 300, 'ml'], ['luk', 1, 'kom'], ['cesnjak', 2, 'režanj'], ['brasno', 1, 'žlica'], ['ulje', 2, 'žlica'], ['mljevenaPaprika', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Rižu skuhajte u slanoj vodi prema uputi na pakiranju.',
      'Piletinu narežite na trakice, posolite i pospite brašnom. Operite dasku, nož i ruke. Luk i češnjak nasjeckajte.',
      'Na ulju popržite piletinu sa svih strana oko 6 minuta.',
      'Dodajte luk i pržite 4 minute, pa umiješajte češnjak i mljevenu papriku.',
      'Ulijte vrhnje i 1 decilitar vode i kuhajte na laganoj vatri 8 minuta. Prerežite deblji komad: meso mora biti cijelo bijelo.',
      'Popaprite i poslužite uz rižu.',
    ],
  },
  {
    id: 'musaka-od-krumpira',
    name: 'Musaka od krumpira',
    about: 'Slojevi krumpira i mljevenog mesa s vrhnjem i jajima, za nedjelju i ponedjeljak.',
    minutes: 95,
    has: 'meso',
    ingredients: [['krumpir', 1200, 'g'], ['mljeveno', 500, 'g'], ['kiselo', 400, 'g'], ['luk', 2, 'kom'], ['cesnjak', 2, 'režanj'], ['jaja', 2, 'kom'], ['ulje', 3, 'žlica'], ['mljevenaPaprika', 1, 'žličica'], ['sol', null], ['papar', null]],
    steps: [
      'Pećnicu zagrijte na 190 °C. Krumpir ogulite i narežite na tanke ploške. Luk i češnjak nasjeckajte.',
      'Na 2 žlice ulja popržite luk, dodajte meso i pržite dok više nema ružičastih dijelova. Umiješajte češnjak, mljevenu papriku, sol i papar.',
      'Posudu za pećnicu premažite ostatkom ulja. Složite polovicu krumpira i posolite, zatim meso, pa ostatak krumpira.',
      'Pokrijte aluminijskom folijom i pecite 50 minuta.',
      'Razmutite jaja i vrhnje, prelijte preko musake i pecite bez folije još oko 20 minuta, dok preljev nije čvrst i zlatan.',
      'Ostavite 10 minuta da se stegne, pa režite.',
    ],
  },
]

export const recipeById = (id: string) => RECIPES.find((r) => r.id === id)
export const isQuick = (r: Recipe) => r.minutes <= 30

/** "bez mesa" also means without fish. */
export function marks(r: Recipe): string[] {
  return [r.has === null ? 'bez mesa' : r.has === 'riba' ? 's ribom' : null, r.kids ? 'za djecu' : null].filter((x): x is string => x != null)
}

// ---------------------------------------------------------------------------
// Amounts
// ---------------------------------------------------------------------------

export const clampPortions = (n: number) => (Number.isFinite(n) ? Math.min(MAX_PORTIONS, Math.max(1, Math.round(n))) : PORTIONS)

function round(n: number, unit: RecipeUnit, whole: boolean): number {
  if (unit === 'g' || unit === 'ml') {
    const step = n >= 100 ? 10 : n >= 20 ? 5 : 1
    return Math.max(1, Math.round(n / step) * step)
  }
  return whole ? Math.max(1, Math.round(n)) : Math.max(0.5, Math.round(n * 2) / 2)
}

/** What the person puts in the pot for this many portions. */
export function scaled([id, amount, unit = 'g']: Ingredient, portions: number): { amount: number; unit: RecipeUnit } | null {
  if (amount == null) return null
  return { amount: round((amount * portions) / PORTIONS, unit, !!itemOf(id).pieces), unit }
}

const halves = (n: number) => (n % 1 ? `${Math.floor(n) || ''}½` : String(n))

/** 1200 g → "1,2 kg", 800 ml → "800 ml". */
export function weight(n: number, fluid = false): string {
  const v = Math.round(n)
  return v >= 1000 ? `${String(Math.round(v / 10) / 100).replace('.', ',')} ${fluid ? 'l' : 'kg'}` : `${v} ${fluid ? 'ml' : 'g'}`
}

/** "2 kom (oko 200 g)", "1½ žlice", "po želji". */
export function amountText(ing: Ingredient, portions: number): string {
  const a = scaled(ing, portions)
  if (!a) return 'po želji'
  const item = itemOf(ing[0])
  const n = halves(a.amount)
  if (a.unit === 'g' || a.unit === 'ml') return weight(a.amount, a.unit === 'ml')
  if (a.unit === 'kom') return item.pieces ? `${n} kom` : `${n} kom (oko ${weight(inBase(ing[0], a.amount, 'kom'))})`
  const forms = { žlica: ['žlica', 'žlice', 'žlica'], žličica: ['žličica', 'žličice', 'žličica'], režanj: ['režanj', 'režnja', 'režnjeva'] }[a.unit]
  return `${n} ${a.amount % 1 ? forms[1] : plural(a.amount, forms[0], forms[1], forms[2])}`
}

/** Grams, millilitres or (eggs) pieces. */
export function inBase(id: ItemId, amount: number, unit: RecipeUnit): number {
  const item = itemOf(id)
  if (item.pieces || unit === 'g' || unit === 'ml') return amount
  const one = unit === 'kom' ? item.kom : unit === 'režanj' ? item.clove : unit === 'žlica' ? (item.spoon ?? 15) : (item.spoon ?? 15) / 3
  return amount * (one ?? 100)
}
