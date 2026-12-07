// Kategorien: f = Felder [Schlüssel, Bezeichnung, Vorschläge, Einheit], en = englischer Suchbegriff
const CATS = [
 {id:'widerstand',l:'Widerstand',i:'〰️',en:'resistor',f:[
   ['wert','Wert',['10','100','220','330','470','1k','2.2k','4.7k','10k','47k','100k','1M'],'Ω'],
   ['bau','Bauform',['THT','0603','0805','1206']],
   ['p','Leistung',['1/4 W','1/2 W','1 W'],'']]},
 {id:'kondensator',l:'Kondensator',i:'⏸️',en:'capacitor',f:[
   ['wert','Wert',['10p','22p','100p','1n','10n','100n','1µ','10µ'],'F'],
   ['typ','Typ',['Keramik','Folie','Tantal']],
   ['bau','Bauform',['THT','0603','0805','1206']],
   ['u','Spannung',['16','25','50','63','100'],'V']]},
 {id:'elko',l:'Elko',i:'🔋',en:'electrolytic capacitor',f:[
   ['wert','Wert',['1µ','10µ','47µ','100µ','220µ','470µ','1000µ','2200µ'],'F'],
   ['u','Spannung',['10','16','25','35','50','63'],'V'],
   ['bau','Bauform',['THT','SMD']]]},
 {id:'led',l:'LED',i:'💡',en:'led',f:[
   ['farbe','Farbe',['rot','grün','blau','gelb','weiß','warmweiß','RGB','orange']],
   ['bau','Bauform',['3 mm','5 mm','0603','0805','1206','5050','WS2812B']]]},
 {id:'diode',l:'Diode',i:'▶️',en:'diode',f:[
   ['typ','Typ',['1N4148','1N4007','1N5819','SS34','Zener']],
   ['wert','Wert (Zener)',['3V3','5V1','12V'],''],
   ['bau','Bauform',['THT','SMD']]]},
 {id:'transistor',l:'Transistor',i:'🔺',en:'transistor',f:[
   ['typ','Typ',['BC547','BC557','2N2222','2N3904','2N3906','S8050','TIP120']],
   ['bau','Gehäuse',['TO-92','SOT-23','TO-220']]]},
 {id:'mosfet',l:'MOSFET',i:'⚡',en:'mosfet',f:[
   ['typ','Typ',['IRLZ44N','IRF540N','AO3400','AO3401','2N7000','IRF4905']],
   ['bau','Gehäuse',['TO-220','SOT-23','TO-92','SO-8']]]},
 {id:'ic',l:'IC',i:'🔲',en:'ic',f:[
   ['typ','Bezeichnung',['NE555','LM358','74HC595','ULN2803','LM7805','AMS1117','TPIC6B595']],
   ['bau','Gehäuse',['DIP','SOIC','SOT-223','TO-220']]]},
 {id:'regler',l:'Spannungsregler',i:'🔌',en:'voltage regulator module',f:[
   ['typ','Typ',['LM7805','AMS1117 3.3V','LM2596','MP1584','XL4015','Step-Up']]]},
 {id:'board',l:'Dev-Board',i:'🧩',en:'development board',f:[
   ['typ','Board',['ESP32','ESP32-C3','ESP8266 D1 mini','Arduino Nano','Arduino Uno','Pro Micro','Raspberry Pi Pico','STM32']]]},
 {id:'modul',l:'Modul / Sensor',i:'📡',en:'module',f:[
   ['typ','Modul',['Relais-Modul','DHT22','BME280','HC-SR04','MAX485','Pegelwandler','OLED 0.96"','INA219']]]},
 {id:'stecker',l:'Stecker / Buchse',i:'🔗',en:'connector',f:[
   ['typ','Typ',['JST-XH','JST-PH','JST-SM','Dupont','Stiftleiste','Buchsenleiste','Schraubklemme','DC-Hohlstecker','USB-C','XT60','Klinke']],
   ['pol','Polzahl',['2','3','4','5','6','8','40'],'-polig'],
   ['raster','Raster',['2,54 mm','2,0 mm','3,5 mm','5,08 mm']]]},
 {id:'taster',l:'Taster / Schalter',i:'🔘',en:'switch',f:[
   ['typ','Typ',['Taster 6×6','Taster 12×12','Kippschalter','Schiebeschalter','DIP-Schalter','Encoder']]]},
 {id:'poti',l:'Poti',i:'🎛️',en:'potentiometer',f:[
   ['wert','Wert',['1k','10k','50k','100k'],'Ω'],
   ['typ','Typ',['Dreh','Trimmer','Schiebe']]]},
 {id:'spule',l:'Spule / Quarz',i:'🌀',en:'inductor',f:[
   ['typ','Typ',['Spule','Quarz','Ferrit']],
   ['wert','Wert',['10µH','22µH','100µH','8 MHz','16 MHz'],'']]},
 {id:'sicherung',l:'Sicherung',i:'🧯',en:'fuse',f:[
   ['wert','Wert',['0,5','1','2','5','10'],'A'],
   ['typ','Typ',['5×20','Kfz','Polyfuse']]]},
 {id:'schraube',l:'Schraube',i:'🔩',en:'screw',f:[
   ['gew','Gewinde',['M2','M2.5','M3','M4','M5']],
   ['len','Länge',['4','6','8','10','12','16','20'],' mm'],
   ['kopf','Kopf',['Zylinder','Senkkopf','Linsenkopf','Abstandsbolzen']]]},
 {id:'mutter',l:'Mutter / Scheibe',i:'⚙️',en:'nut',f:[
   ['gew','Gewinde',['M2','M2.5','M3','M4','M5']],
   ['typ','Art',['Mutter','Stoppmutter','Einschmelzmutter','Unterlegscheibe']]]},
 {id:'feder',l:'Feder',i:'➰',en:'spring',f:[
   ['typ','Art',['Druckfeder','Zugfeder','Sortiment']],
   ['mass','Maße',[],'']]},
 {id:'kabel',l:'Kabel / Litze',i:'🧵',en:'wire',f:[
   ['typ','Typ',['Litze','Schrumpfschlauch','Jumper-Kabel','Flachband']],
   ['q','Querschnitt',['AWG 22','AWG 26','0,5 mm²'],'']]},
 {id:'sonstiges',l:'Sonstiges',i:'📦',en:'',f:[['typ','Was ist es?',[]]]}
];
