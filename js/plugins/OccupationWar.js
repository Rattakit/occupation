//=============================================================================
// OccupationWar.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc เกมวางแผนการรบแบบหมากกระดาน (ซื้อทหาร วางกำลัง ยิงด้วยลูกเต๋า)
 * @author Claude
 *
 * @help
 * เมื่อเปิด "ใช้เป็นเกมหลัก" หน้าแรกของเกมจะเข้าสู่เกมวางแผนการรบ
 * ปิดตัวเลือกนี้เพื่อกลับไปใช้หน้าแรกและแผนที่ RPG ตามปกติ
 *
 * ปรับค่าทหารได้ที่ตาราง UNITS และเงินของแต่ละด่านที่ STAGES ในไฟล์นี้
 *
 * --- แก้สมรภูมิในโปรแกรม RPG Maker ---
 * สมรภูมิคือแผนที่ชื่อ WAR1 - WAR8 ปรับขนาดได้ตั้งแต่ 12 x 11 ถึง 40 x 40
 * วาดด้วยไทล์เซ็ต Overworld ได้ตามปกติ เกมจะรู้ภูมิประเทศจากไทล์เอง:
 *   Sea, Pond = แม่น้ำ   Deep Sea = ทะเล   ป่าทุกแบบ = ป่า
 *   ภูเขาและเนินทุกแบบ = ภูเขา   ถนนทุกแบบ = ถนน
 *   พื้นจุดสีทอง (A2 แถว 2 ช่อง 4) = นาข้าว   เนินทราย (A2 แถว 3 ช่อง 2) = ทราย
 *   สะพานและท่าเรือไม้ = สะพาน   บ้าน เมือง ปราสาท หอคอย = เมือง
 *   นอกเหนือจากนี้ = ที่ราบ
 *
 * อีเวนต์ชื่อ P1, P2, P3 = ตำแหน่งผู้บัญชาการ ลากไปวางที่อื่นได้
 *
 * Region ID
 *   1, 2, 3 = เขตวางกำลังของผู้เล่น 1, 2, 3
 *   บังคับภูมิประเทศเอง (ไม่สนใจไทล์): 11 ที่ราบ  12 ถนน  13 ป่า
 *   14 ภูเขา  15 เมือง  16 แม่น้ำ  17 ทะเล  18 สะพาน  19 นาข้าว  20 ทราย
 *
 * @param mainGame
 * @text ใช้เป็นเกมหลัก
 * @type boolean
 * @default true
 *
 * @param turnOrders
 * @text จำนวนหมากที่สั่งได้ต่อตา
 * @desc 0 = ตามที่ตั้งไว้ในแต่ละด่าน, 1 = สลับกันเดินทีละตัวแบบหมากรุก
 * @type number
 * @min 0
 * @max 10
 * @default 0
 *
 * @param fogOfWar
 * @text หมอกสงคราม
 * @desc เปิด = เห็นศัตรูเฉพาะในระยะมองเห็นของทหารตัวเอง
 * @type boolean
 * @default true
 *
 * @param signalServer
 * @text เซิร์ฟเวอร์จับคู่ห้องออนไลน์
 * @desc เว้นค่าเดิมไว้ได้ ใช้เซิร์ฟเวอร์สาธารณะของ PeerJS
 * @type string
 * @default wss://0.peerjs.com/peerjs
 *
 * @param turnServer
 * @text เซิร์ฟเวอร์ส่งต่อ TURN (ไม่บังคับ)
 * @desc ช่วยเครือข่ายที่ต่อกันตรงๆ ไม่ได้ เช่น turn:example.com:3478 ผู้เล่นทุกคนจะเห็นค่านี้ได้
 * @type string
 *
 * @param turnUser
 * @text ชื่อผู้ใช้ TURN
 * @type string
 *
 * @param turnPassword
 * @text รหัสผ่าน TURN
 * @type string
 *
 * @command open
 * @text เปิดเกมวางแผนการรบ
 */

(() => {
    "use strict";

    const pluginName = "OccupationWar";
    const params = PluginManager.parameters(pluginName);
    const MAIN_GAME = params.mainGame !== "false";
    const SIGNAL_SERVER = params.signalServer || "wss://0.peerjs.com/peerjs";
    const ORDERS = Number(params.turnOrders || 0); // 0 = ใช้ค่า orders ของแต่ละด่าน

    const FOG = params.fogOfWar !== "false";

    // ขนาดสนามที่กำลังเล่น เปลี่ยนตามแผนที่ด้วย setBoardSize
    let COLS = 24;
    let ROWS = 18;
    const MIN_SIZE = [12, 11];
    const MAX_SIZE = [40, 40];
    const VIEW_COLS = 12; // จำนวนช่องที่เห็นพร้อมกันบนจอ
    const VIEW_ROWS = 11;
    const MAX_UNITS = 20;
    const GUARD = 3; // ลดความเสียหายของผู้บัญชาการเมื่อมีเพื่อนอยู่ติดกัน
    const ROUND_LIMIT = 60;
    const BOMB = { cost: 50, dice: 3, limit: 4 }; // ราคา, ลูกเต๋า, จำนวนที่วางค้างได้ต่อฝ่าย
    const SPY = { money: 100, rounds: 2 }; // เงินที่ขโมยได้, จำนวนรอบที่เห็นกองทัพศัตรู

    //=========================================================================
    // ข้อมูลทหาร
    // cls: ประเภทเป้าหมาย, move: ประเภทการเดิน, dice: จำนวนลูกเต๋า
    // vs: แต้มบวก/ลบเมื่อยิงเป้าหมายแต่ละประเภท
    // sight: ระยะมองเห็น (ต้องไม่น้อยกว่า range)
    // stealth: ศัตรูเห็นเมื่ออยู่ติดกันเท่านั้น ยกเว้นหน่วยที่มี detect
    // detect: ระยะที่จับหน่วยซ่อนตัวและระเบิดได้
    // silent: โจมตีแล้วไม่ถูกยิงสวน, bomber: วางระเบิดได้
    // min: ระยะยิงใกล้สุด, cannot: ประเภทที่ยิงไม่ได้, splash: โดนศัตรูรอบเป้าหมายด้วย
    // suicide: ใช้ได้ครั้งเดียว, radar: อากาศแปรปรวนไม่มีผล

    const UNITS = {
        commander: {
            name: "ผู้บัญชาการ", cost: 0, hp: 40, mv: 2, range: 1, sight: 3, dice: 3,
            cls: "person", move: "foot", vs: {},
            note: "ถ้าตายแพ้ทันที มีเพื่อนอยู่ติดกันจะถูกยิงเบาลง 3"
        },
        infantry: {
            name: "ทหารบก", cost: 100, hp: 10, mv: 3, range: 1, sight: 2, dice: 1,
            cls: "person", move: "foot", vs: { person: 1, armor: -2, ship: -2, air: -2 },
            note: "ราคาถูก ข้ามภูเขาได้"
        },
        marine: {
            name: "ทหารเรือ", cost: 150, hp: 10, mv: 3, range: 1, sight: 2, dice: 1,
            cls: "person", move: "amphibious", vs: { person: 1, ship: 3, armor: -2, air: -2 },
            note: "ว่ายข้ามน้ำได้ เก่งสู้เรือ"
        },
        airman: {
            name: "ทหารอากาศ", cost: 200, hp: 9, mv: 4, range: 2, sight: 3, dice: 1,
            cls: "person", move: "para", vs: { air: 4, armor: -2, ship: -2 },
            note: "กระโดดร่มข้ามทุกอย่าง ยิงเครื่องบินเก่ง"
        },
        sniper: {
            name: "สไนเปอร์", cost: 250, hp: 6, mv: 3, range: 3, sight: 3, dice: 1,
            cls: "person", move: "foot", vs: { person: 3, light: -1, armor: -4, ship: -4, air: -1 },
            note: "ยิงไกล 3 ช่อง บนภูเขาได้ 4"
        },
        engineer: {
            name: "ทหารช่าง", cost: 200, hp: 8, mv: 3, range: 1, sight: 2, dice: 1,
            cls: "person", move: "engineer", vs: { armor: 3, light: 2, air: -2 },
            detect: 2, bomber: true,
            note: "สร้างทาง ซ่อมยานรบ วางและกู้ระเบิด"
        },
        medic: {
            name: "หน่วยแพทย์", cost: 200, hp: 8, mv: 3, range: 1, sight: 2, dice: 0,
            cls: "person", move: "foot", vs: {},
            note: "รักษาทหารที่อยู่ติดกัน ไม่โจมตี"
        },
        jeep: {
            name: "รถจี๊ป", cost: 250, hp: 13, mv: 4, range: 1, sight: 3, dice: 2,
            cls: "light", move: "wheel", vs: { person: 1, armor: -4, ship: -4, air: -2 },
            note: "เร็ว เก่งไล่ทหารราบ"
        },
        tank: {
            name: "รถถัง", cost: 500, hp: 24, mv: 3, range: 2, sight: 2, dice: 3,
            cls: "armor", move: "track", vs: { light: 2, air: -5 },
            note: "แข็งแกร่ง ยิง 2 ช่อง ยิงเครื่องบินไม่ค่อยโดน"
        },
        ship: {
            name: "เรือรบ", cost: 500, hp: 26, mv: 5, range: 3, sight: 3, dice: 2,
            cls: "ship", move: "ship", vs: { ship: 2 },
            note: "เดินในน้ำเท่านั้น ยิงไกล 3 ช่อง"
        },
        heli: {
            name: "ฮอ", cost: 450, hp: 14, mv: 5, range: 2, sight: 4, dice: 2,
            cls: "air", move: "air", vs: { armor: 3, light: 1 },
            note: "บินข้ามทุกอย่าง เก่งสู้รถถัง"
        },
        plane: {
            name: "เครื่องบินทิ้งระเบิด", cost: 550, hp: 15, mv: 6, range: 1, sight: 3, dice: 3,
            cls: "air", move: "air", vs: { ship: 3, armor: 1, air: -3 },
            note: "บินไกล ทิ้งระเบิดแรง สู้เครื่องบินด้วยกันไม่เก่ง"
        },
        scout: {
            name: "หน่วยสอดแนม", cost: 150, hp: 8, mv: 4, range: 1, sight: 4, dice: 1,
            cls: "person", move: "foot", vs: { armor: -3, ship: -3, air: -3 }, detect: 3,
            note: "มองไกล 4 ช่อง จับสายลับและระเบิดได้"
        },
        recon: {
            name: "เครื่องบินสอดแนม", cost: 300, hp: 10, mv: 7, range: 1, sight: 5, dice: 0,
            cls: "air", move: "air", vs: {}, detect: 2,
            note: "บินเร็ว มองไกล 5 ช่อง ไม่มีอาวุธ"
        },
        spy: {
            name: "สายลับ", cost: 250, hp: 6, mv: 4, range: 1, sight: 3, dice: 0,
            cls: "person", move: "foot", vs: {}, stealth: true,
            note: "ซ่อนตัว ล้วงข้อมูลและขโมยเงินศัตรูที่อยู่ติดกัน"
        },
        commando: {
            name: "หน่วยรบพิเศษ", cost: 400, hp: 11, mv: 4, range: 1, sight: 3, dice: 2,
            cls: "person", move: "engineer", vs: { person: 2, light: 1, ship: -2, air: -3 },
            stealth: true, detect: 2, silent: true, bomber: true,
            note: "ซ่อนตัว โจมตีแล้วไม่ถูกยิงสวน วางระเบิดได้"
        },
        rocketeer: {
            name: "ทหารจรวด", cost: 250, hp: 9, mv: 3, range: 2, sight: 2, dice: 2,
            cls: "person", move: "foot", vs: { armor: 4, light: 2, ship: 1, person: -4, air: -2 },
            note: "จรวดประทับบ่า เก่งสู้รถถัง"
        },
        buggy: {
            name: "รถทะเลทราย", cost: 300, hp: 12, mv: 5, range: 1, sight: 3, dice: 2,
            cls: "light", move: "dune", vs: { person: 1, light: 1, armor: -4, ship: -4, air: -2 },
            note: "วิ่งบนทรายได้ และไม่ติดโคลนตอนฝนตก"
        },
        amtrac: {
            name: "รถสะเทินน้ำ", cost: 400, hp: 17, mv: 4, range: 1, sight: 2, dice: 2,
            cls: "armor", move: "hover", vs: { person: 2, armor: -2, air: -3 },
            note: "ลุยนาข้าว แม่น้ำ และทะเลได้"
        },
        aa: {
            name: "รถต่อต้านอากาศยาน", cost: 400, hp: 14, mv: 3, range: 4, sight: 3, dice: 2,
            cls: "light", move: "track", vs: { air: 5, person: -2, light: -3, armor: -5, ship: -5 }, radar: true,
            note: "ยิงเครื่องบินไกล 4 ช่อง ใช้เรดาร์สู้ฝน"
        },
        mlrs: {
            name: "รถจรวดหลายลำกล้อง", cost: 600, hp: 11, mv: 3, range: 5, min: 2, sight: 2, dice: 3,
            cls: "light", move: "wheel", vs: { person: 2, light: 2 }, cannot: ["air"], splash: true,
            note: "ยิง 2-5 ช่อง โดนศัตรูรอบเป้าหมายด้วย"
        },
        howitzer: {
            name: "ปืนใหญ่อัตตาจร", cost: 500, hp: 14, mv: 2, range: 4, min: 2, sight: 2, dice: 3,
            cls: "armor", move: "track", vs: { armor: 1, ship: 1 }, cannot: ["air"],
            note: "ยิงแรง 2-4 ช่อง แต่ยิงตัวที่อยู่ติดกันไม่ได้"
        },
        radar: {
            name: "รถเรดาร์", cost: 300, hp: 10, mv: 3, range: 1, sight: 6, dice: 0,
            cls: "light", move: "wheel", vs: {}, detect: 3, radar: true,
            note: "มองไกล 6 ช่องแม้ฝนตก ไม่มีอาวุธ"
        },
        gunboat: {
            name: "เรือตรวจการณ์", cost: 250, hp: 13, mv: 6, range: 2, sight: 4, dice: 1,
            cls: "ship", move: "ship", vs: { person: 1, light: 1, ship: 1, armor: -2 }, detect: 3,
            note: "เร็ว ราคาถูก จับเรือดำน้ำได้"
        },
        destroyer: {
            name: "เรือพิฆาต", cost: 600, hp: 20, mv: 5, range: 4, sight: 4, dice: 2,
            cls: "ship", move: "ship", vs: { air: 4, person: -2, light: -2, armor: -3 }, detect: 2, radar: true,
            note: "เรือยิงเครื่องบินไกล 4 ช่อง จับเรือดำน้ำได้"
        },
        sub: {
            name: "เรือดำน้ำ", cost: 400, hp: 13, mv: 4, range: 2, sight: 3, dice: 3,
            cls: "ship", move: "ship", vs: { ship: 4, person: -3, light: -2, armor: -3 },
            stealth: true, silent: true, cannot: ["air"],
            note: "ซ่อนตัวใต้น้ำ ยิงแล้วไม่ถูกยิงสวน"
        },
        fighter: {
            name: "เครื่องบินขับไล่", cost: 550, hp: 14, mv: 7, range: 2, sight: 3, dice: 2,
            cls: "air", move: "air", vs: { air: 5, light: -1, person: -2, armor: -3, ship: -2 }, radar: true,
            note: "ครองอากาศ บินได้เต็มที่แม้ฝนตก"
        },
        drone: {
            name: "โดรนพลีชีพ", cost: 150, hp: 5, mv: 6, range: 1, sight: 3, dice: 3,
            cls: "air", move: "air", vs: { armor: 3, light: 2, air: -4 }, silent: true, suicide: true,
            note: "พุ่งชนเป้าหมายแล้วระเบิดตัวเอง ใช้ได้ครั้งเดียว"
        }
    };
    // เหล่าทัพในหน้าเลือกหน่วย เหล่าละหนึ่งแท็บ ไม่เกิน 10 ชนิด
    const BRANCHES = [
        { name: "คน", color: "#5f8f3e", types: ["infantry", "marine", "airman", "sniper", "rocketeer",
            "commando", "engineer", "medic", "scout", "spy"] },
        { name: "รถ", color: "#b5702c", types: ["jeep", "buggy", "amtrac", "tank", "aa", "mlrs", "howitzer", "radar"] },
        { name: "เรือ", color: "#2c7fa8", types: ["gunboat", "ship", "destroyer", "sub"] },
        { name: "เครื่องบิน", color: "#6f5bb8", types: ["heli", "plane", "fighter", "drone", "recon"] }
    ];
    const SHOP = [].concat(...BRANCHES.map(branch => branch.types));
    const SHOP_COLS = 5;

    // ความสามารถที่แสดงในหน้าเลือกหน่วย
    const STEALTH_TEXT = "ซ่อนตัว ศัตรูเห็นเมื่ออยู่ติดกัน";
    const BOMB_TEXT = `วางระเบิดได้ ลูกละ ${BOMB.cost} เงิน`;
    const AIR_TEXT = ["บินข้ามได้ทุกอย่าง", "ไม่โดนระเบิดที่วางไว้"];
    const DRIVE_TEXT = ["วิ่งบนถนนได้ไกล 2 เท่า"];
    const RADAR_TEXT = "มีเรดาร์ อากาศแย่ไม่มีผล";
    const SKILLS = {
        infantry: ["เดินขึ้นภูเขาได้", "ราคาถูกที่สุด ใช้คุ้มกันได้ดี"],
        marine: ["ว่ายข้ามแม่น้ำและทะเลได้", "เดินขึ้นภูเขาได้"],
        airman: ["กระโดดร่มข้ามได้ทุกอย่าง", "ลงบนน้ำไม่ได้", "บนภูเขายิงไกลขึ้น 1 ช่อง"],
        sniper: ["ยิงไกลจนศัตรูยิงสวนไม่ถึง", "บนภูเขายิงไกลขึ้น 1 ช่อง"],
        commando: [STEALTH_TEXT, "โจมตีแล้วไม่ถูกยิงสวน", BOMB_TEXT, "ข้ามแม่น้ำได้"],
        jeep: DRIVE_TEXT,
        tank: ["ยิงแรงและทนทาน", ...DRIVE_TEXT],
        rocketeer: ["ยิงรถถังแรงมาก", "ยิงไกล 2 ช่อง"],
        buggy: ["วิ่งบนทรายได้", "ฝนตกก็ไม่ติดโคลน", ...DRIVE_TEXT],
        amtrac: ["ลุยนาข้าวได้", "ข้ามแม่น้ำและทะเลได้", ...DRIVE_TEXT],
        aa: ["ยิงเครื่องบินไกล 4 ช่อง", RADAR_TEXT, ...DRIVE_TEXT],
        mlrs: ["ยิงไกล 2-5 ช่อง", "ศัตรูที่ติดเป้าหมายโดนครึ่งหนึ่ง", "ยิงตัวที่อยู่ติดกันไม่ได้", "ควรมีหน่วยอื่นช่วยมองเห็น"],
        howitzer: ["ยิงไกล 2-4 ช่อง แรง 3 ลูกเต๋า", "ยิงตัวที่อยู่ติดกันไม่ได้", "ควรมีหน่วยอื่นช่วยมองเห็น"],
        radar: ["มองเห็นได้ไกลที่สุด", `จับหน่วยซ่อนตัวใน ${UNITS.radar.detect} ช่อง`, RADAR_TEXT, "โจมตีไม่ได้"],
        gunboat: ["เรือเร็ว มองไกล 4 ช่อง", `จับเรือดำน้ำใน ${UNITS.gunboat.detect} ช่อง`],
        destroyer: ["ยิงเครื่องบินไกล 4 ช่อง", `จับเรือดำน้ำใน ${UNITS.destroyer.detect} ช่อง`, RADAR_TEXT],
        sub: [STEALTH_TEXT, "โจมตีแล้วไม่ถูกยิงสวน"],
        fighter: ["ยิงเครื่องบินแรงมาก", RADAR_TEXT, ...AIR_TEXT],
        drone: ["พุ่งชนแล้วระเบิดตัวเอง", "ใช้ได้ครั้งเดียว", "ไม่ถูกยิงสวน", ...AIR_TEXT],
        ship: ["เดินได้เฉพาะในน้ำ", "ยิงถล่มชายฝั่งจากระยะไกล"],
        heli: AIR_TEXT,
        plane: ["ทิ้งระเบิดแรง 3 ลูกเต๋า", ...AIR_TEXT],
        engineer: ["สร้างสะพาน ปูทางข้ามนาและทราย", "ซ่อมรถ รถถัง เรือ อากาศยาน", BOMB_TEXT, "กู้ระเบิดของศัตรูได้"],
        medic: ["รักษาทหารที่อยู่ติดกัน 3-8 พลัง", "โจมตีไม่ได้"],
        scout: ["มองเห็นได้ไกล", `จับหน่วยซ่อนตัวใน ${UNITS.scout.detect} ช่อง`, "มองเห็นระเบิดของศัตรู"],
        recon: ["บินเร็ว มองเห็นได้ไกล", `จับหน่วยซ่อนตัวใน ${UNITS.recon.detect} ช่อง`, ...AIR_TEXT, "โจมตีไม่ได้"],
        spy: [STEALTH_TEXT, `ขโมยเงินศัตรู ${SPY.money}`, `เปิดเผยทั้งกองทัพศัตรู ${SPY.rounds} รอบ`, "โจมตีไม่ได้"]
    };
    const CLASS_NAMES = {
        person: "ทหาร", light: "รถ", armor: "รถถัง", ship: "เรือ", air: "อากาศยาน"
    };

    // . ที่ราบ  = ถนน  f ป่า  m ภูเขา  t เมือง  r แม่น้ำ  s ทะเล  b สะพาน
    // p นาข้าว  d ทราย
    const TERRAIN = {
        ".": { name: "ที่ราบ", def: 0 },
        "=": { name: "ถนน", def: 0 },
        f: { name: "ป่า", def: 1 },
        m: { name: "ภูเขา", def: 2 },
        t: { name: "เมือง", def: 2 },
        r: { name: "แม่น้ำ", def: 0 },
        s: { name: "ทะเล", def: 0 },
        b: { name: "สะพาน", def: 0 },
        p: { name: "นาข้าว", def: 0 },
        d: { name: "ทราย", def: 0 }
    };
    // แรงเดินต่อช่องของแต่ละวิธีเดิน ภูมิประเทศที่ไม่มีในตารางคือเข้าไม่ได้
    const FOOT = { ".": 1, "=": 1, f: 1, m: 2, t: 1, b: 1, p: 2, d: 2 };
    const WHEEL = { ".": 1, "=": 0.5, t: 1, b: 0.5 };
    const ANY = { ".": 1, "=": 1, f: 1, m: 1, t: 1, r: 1, s: 1, b: 1, p: 1, d: 1 };
    const MOVE = {
        foot: FOOT,
        engineer: { ...FOOT, r: 2 },
        amphibious: { ...FOOT, p: 1, r: 1, s: 1 },
        wheel: WHEEL,
        dune: { ...WHEEL, d: 1 },
        track: { ...WHEEL, f: 2, d: 1 },
        hover: { ...WHEEL, p: 1, r: 1, s: 1 },
        ship: { r: 1, s: 1, b: 1 },
        air: ANY,
        para: ANY
    };

    // อากาศแปรปรวน: ทุกหน่วยมองเห็นสั้นลง อากาศยานบินช้าและยิงเบาลง รถล้อติดโคลนบนที่ราบ
    // หน่วยที่มี radar ไม่ได้รับผล
    const WEATHER = {
        rain: { name: "ฝนตก", bgs: "Rain1" },
        sand: { name: "พายุทราย", bgs: "Wind3" },
        snow: { name: "พายุหิมะ", bgs: "Wind1" }
    };
    const STORM = { sight: 1, move: 2, bonus: -2, mud: 2 };

    // ภูมิประเทศที่หน่วยชนิดนี้หยุดหรือผ่านไม่ได้
    const barriersOf = type => {
        const { move } = UNITS[type];
        if (move === "ship") return "บนบก";
        const list = Object.keys(TERRAIN).filter(t => MOVE[move][t] === undefined ||
            (move === "para" && (t === "r" || t === "s")));
        return list.map(t => ({ r: "น้ำ", s: "ทะเล", p: "นา" }[t] || TERRAIN[t].name)).join(" ");
    };

    //=========================================================================
    // สมรภูมิ
    // budget: เงินของผู้เล่น, enemy: เงินของ AI, orders: จำนวนหมากที่สั่งได้ต่อตา
    // weather: อากาศแปรปรวนเริ่มรอบ first นาน length รอบ แล้วกลับมาทุก every รอบ
    // maps: หมายเลขแผนที่ใน RPG Maker { 2: แบบ 2 ฝ่าย, 3: แบบ 3 ฝ่าย }

    const STAGES = [
        {
            name: "ทุ่งราบ", budget: 3000, enemy: 2300, orders: 3, noise: 120, bgm: "Battle1",
            maps: { 2: 4, 3: 5 }, weather: { kind: "rain", first: 5, every: 12, length: 4 },
            note: ["นาข้าวกลางสนาม รถติดหล่ม ใช้คนหรือรถสะเทินน้ำ", "มีฝนตกเป็นช่วง  ไม่มีน้ำสำหรับเรือ"],
            buys: {
                infantry: 4, sniper: 2, rocketeer: 2, jeep: 2, buggy: 1, amtrac: 1, tank: 2, aa: 1, mlrs: 1,
                howitzer: 1, medic: 1, airman: 1, scout: 2, drone: 1, recon: 1, spy: 1, commando: 1
            }
        },
        {
            name: "แม่น้ำ", budget: 3300, enemy: 2900, orders: 3, noise: 90, bgm: "Battle2",
            maps: { 2: 6, 3: 7 }, weather: { kind: "rain", first: 4, every: 10, length: 4 },
            note: ["แม่น้ำกั้นกลาง มีสะพานไม่กี่แห่ง และมีนาข้าว", "ทหารช่างสร้างทางเพิ่มได้  มีฝนตกเป็นช่วง"],
            buys: {
                infantry: 3, marine: 3, sniper: 2, rocketeer: 2, jeep: 1, amtrac: 3, tank: 2, aa: 1, mlrs: 1,
                howitzer: 1, gunboat: 1, heli: 1, drone: 1, engineer: 1, scout: 1, recon: 1, spy: 1, commando: 1
            }
        },
        {
            name: "ภูเขาหิมะ", budget: 3700, enemy: 3600, orders: 3, noise: 70, bgm: "Battle3",
            maps: { 2: 8, 3: 9 }, weather: { kind: "snow", first: 5, every: 11, length: 4 },
            note: ["ภูเขาขวางทาง รถผ่านได้แค่บางช่อง", "พายุหิมะมาเป็นช่วง ทำให้มองเห็นสั้นลง"],
            buys: {
                infantry: 4, sniper: 3, rocketeer: 2, airman: 2, tank: 2, howitzer: 2, aa: 1, mlrs: 1, heli: 2,
                fighter: 1, drone: 1, medic: 1, scout: 1, radar: 1, spy: 1, commando: 2
            }
        },
        {
            name: "หมู่เกาะกลางทะเล", budget: 4200, enemy: 4200, orders: 3, noise: 50, bgm: "Battle4",
            maps: { 2: 10, 3: 11 }, weather: { kind: "rain", first: 6, every: 12, length: 4 },
            note: ["ทะเลกั้นทุกฝ่าย รถและทหารบกข้ามไม่ได้", "ใช้เรือ ทหารเรือ ทหารอากาศ และอากาศยาน"],
            buys: {
                marine: 4, airman: 3, amtrac: 3, gunboat: 2, ship: 3, destroyer: 2, sub: 2, heli: 2, plane: 2,
                fighter: 1, drone: 1, recon: 1
            }
        },
        {
            name: "สมรภูมิทะเลทราย", budget: 4800, enemy: 5400, orders: 3, noise: 30, bgm: "Battle6",
            maps: { 2: 12, 3: 13 }, weather: { kind: "sand", first: 5, every: 11, length: 4 },
            note: ["เนินทรายใช้รถทะเลทรายหรือรถตีนตะขาบ", "พายุทรายมาเป็นช่วง ใช้หน่วยที่มีเรดาร์"],
            buys: {
                infantry: 2, marine: 1, airman: 1, sniper: 2, rocketeer: 2, buggy: 3, amtrac: 1, tank: 3,
                aa: 2, mlrs: 2, howitzer: 1, radar: 1, ship: 1, gunboat: 1, heli: 2, plane: 1, fighter: 1,
                drone: 1, medic: 1, engineer: 1, scout: 1, spy: 1, commando: 1
            }
        },
        // สนามเล็ก 12 x 11 จบเร็ว ไว้ทดสอบ
        {
            name: "ทุ่งราบ (เล็ก)", budget: 1500, enemy: 1200, orders: 2, noise: 120, bgm: "Battle1",
            maps: { 2: 14, 3: 15 }, weather: { kind: "rain", first: 3, every: 8, length: 3 },
            note: ["สนามเล็ก มีทั้งนาข้าว ทราย และฝน", "ไม่มีน้ำ จึงใช้เรือไม่ได้"],
            buys: {
                infantry: 4, sniper: 2, rocketeer: 2, jeep: 2, buggy: 1, amtrac: 1, tank: 2, aa: 1, mlrs: 1,
                medic: 1, airman: 1, drone: 1, scout: 1, spy: 1, commando: 1
            }
        },
        {
            name: "แม่น้ำ (เล็ก)", budget: 1700, enemy: 1500, orders: 2, noise: 90, bgm: "Battle2",
            maps: { 2: 16, 3: 17 }, weather: { kind: "rain", first: 3, every: 8, length: 3 },
            note: ["สนามเล็ก มีแม่น้ำกั้นกลาง", "ไว้ทดสอบสะพานและทหารช่าง"],
            buys: {
                infantry: 3, marine: 3, sniper: 1, rocketeer: 1, jeep: 1, amtrac: 2, tank: 2, mlrs: 1, heli: 1,
                drone: 1, engineer: 1, scout: 1, spy: 1, commando: 1
            }
        },
        {
            name: "หมู่เกาะ (เล็ก)", budget: 2200, enemy: 2200, orders: 2, noise: 50, bgm: "Battle4",
            maps: { 2: 18, 3: 19 }, weather: { kind: "rain", first: 3, every: 8, length: 3 },
            note: ["สนามเล็ก มีทะเลกั้นทุกฝ่าย", "ไว้ทดสอบเรือและอากาศยาน"],
            buys: {
                marine: 4, airman: 2, amtrac: 2, gunboat: 2, ship: 2, destroyer: 1, sub: 1, heli: 2, plane: 1,
                fighter: 1, recon: 1
            }
        }
    ];

    //=========================================================================
    // อ่านสมรภูมิจากแผนที่ RPG Maker

    const FOREST_BLOCKS = [4, 5, 12, 20, 28]; // หมายเลขบล็อกใน World_A2
    const MOUNTAIN_BLOCKS = [6, 7, 14, 15, 22, 23, 25, 30, 31];
    const ROAD_BLOCKS = [13, 21];
    const PADDY_BLOCK = 11;
    const SAND_BLOCK = 17;
    const WATER_KINDS = { 0: "r", 8: "r", 1: "s" }; // หมายเลขบล็อกใน World_A1
    const BRIDGE_TILE = 24;
    const PLANK_TILE = 2; // ทางไม้ที่ทหารช่างปูบนนาและทราย
    const BRIDGE_TILES = [3, 24, 25, 28, 29];
    const REGION_TERRAIN = { 11: ".", 12: "=", 13: "f", 14: "m", 15: "t", 16: "r", 17: "s", 18: "b", 19: "p", 20: "d" };

    // ภูมิประเทศของไทล์หนึ่งแผ่น คืน null ถ้าไทล์นั้นไม่มีผล ให้ดูเลเยอร์ถัดลงไป
    const tileTerrain = id => {
        if (id === PLANK_TILE) return "=";
        if (BRIDGE_TILES.includes(id)) return "b";
        if (id >= 32 && id < 184) return "t";
        if (id < 2048 || id >= 4352) return null;
        const kind = Math.floor((id - 2048) / 48);
        if (kind < 16) return WATER_KINDS[kind] || null;
        const block = kind - 16;
        if (FOREST_BLOCKS.includes(block)) return "f";
        if (MOUNTAIN_BLOCKS.includes(block)) return "m";
        if (block === PADDY_BLOCK) return "p";
        if (block === SAND_BLOCK) return "d";
        return ROAD_BLOCKS.includes(block) ? "=" : null;
    };

    const sideCount = players => (players === 3 ? 3 : 2);

    // field: { cols, rows, terrain, zones, homes, data, tilesetId } หรือ { error } ถ้าแผนที่ไม่ครบ
    const parseField = (map, sides) => {
        const { width: cols, height: rows } = map;
        if (cols < MIN_SIZE[0] || rows < MIN_SIZE[1] || cols > MAX_SIZE[0] || rows > MAX_SIZE[1]) {
            return { error: `ขนาดแผนที่ต้องอยู่ระหว่าง ${MIN_SIZE.join(" x ")} ถึง ${MAX_SIZE.join(" x ")}` };
        }
        const size = cols * rows;
        const terrain = [];
        const zones = map.data.slice(size * 5, size * 6);
        for (let pos = 0; pos < size; pos++) {
            let found = REGION_TERRAIN[zones[pos]] || null;
            for (let z = 3; z >= 0 && !found; z--) found = tileTerrain(map.data[z * size + pos]);
            terrain.push(found || ".");
        }
        const homes = [];
        for (let i = 1; i <= sides; i++) {
            const event = map.events.find(e => e && e.name.trim().toUpperCase() === `P${i}`);
            if (!event) return { error: `ไม่พบอีเวนต์ชื่อ P${i}` };
            const pos = event.y * cols + event.x;
            if (MOVE.foot[terrain[pos]] === undefined) return { error: `P${i} ต้องอยู่บนพื้นดิน` };
            if (homes.includes(pos)) return { error: `P${i} ซ้อนกับผู้เล่นอื่น` };
            if (!zones.includes(i)) return { error: `ไม่มีเขตวางกำลัง Region ${i}` };
            homes.push(pos);
        }
        return { cols, rows, terrain, zones, homes, data: map.data, tilesetId: map.tilesetId };
    };

    const fieldName = id => `$warMap${id}`;
    const stageMapIds = STAGES.reduce((list, stage) => list.concat(Object.values(stage.maps)), []);
    const fields = {};

    const requestFields = () => {
        for (const id of stageMapIds) {
            if (window[fieldName(id)] === undefined) {
                DataManager.loadDataFile(fieldName(id), `Map${String(id).padStart(3, "0")}.json`);
            }
        }
    };

    const fieldsReady = () => {
        DataManager.checkError();
        return stageMapIds.every(id => window[fieldName(id)]);
    };

    const fieldOf = (stage, players) => {
        const sides = sideCount(players);
        const id = stage.maps[sides];
        return fields[id] || (fields[id] = parseField(window[fieldName(id)], sides));
    };

    //=========================================================================
    // WarEngine: กติกาทั้งหมด ไม่ขึ้นกับหน้าจอ
    // players = 1: ฝ่าย 0 คือผู้เล่น ฝ่าย 1 คือ AI, players = 2-3: ทุกฝ่ายเป็นคน

    const rand = n => Math.floor(Math.random() * n);
    const COMMANDER_VALUE = 3000;

    // ระยะระหว่างทุกคู่ช่อง ช่องติดกันนับแนวทแยงเป็น 1 ไกลกว่านั้นนับตามช่องเดิน
    let REACH = null;
    const setBoardSize = (cols, rows) => {
        if (REACH && cols === COLS && rows === ROWS) return;
        COLS = cols;
        ROWS = rows;
        const size = cols * rows;
        REACH = new Uint8Array(size * size);
        for (let a = 0; a < size; a++) {
            for (let b = 0; b < size; b++) {
                const dx = Math.abs(a % cols - b % cols);
                const dy = Math.abs(Math.floor(a / cols) - Math.floor(b / cols));
                REACH[a * size + b] = Math.max(dx, dy) <= 1 ? Math.max(dx, dy) : dx + dy;
            }
        }
    };

    class WarEngine {
        constructor(stage, players, field) {
            setBoardSize(field.cols, field.rows);
            this.stage = stage;
            this.players = players;
            this.homes = field.homes;
            this.zones = field.zones;
            this.sides = this.homes.map((_, side) => side);
            this.terrain = field.terrain.slice();
            this.units = [];
            this.bombs = []; // { pos, side }
            this.pending = 0; // หมากที่เดินแล้วและกำลังรอเลือกว่าจะทำอะไร
            this.stayed = false; // หมากที่รออยู่ยังไม่ได้ออกจากช่องเดิม
            this.guess = {}; // ที่ที่ AI คาดว่าผู้บัญชาการศัตรูอยู่
            this.money = this.sides.map(side => (this.isAI(side) ? stage.enemy : stage.budget));
            this.side = 0;
            this.round = 1;
            this.nextId = 1;
            this.random = Math.random; // ออนไลน์จะเปลี่ยนเป็นเลขสุ่มชุดเดียวกันทุกเครื่อง
            this.resetOrders();
            for (const side of this.sides) this.addUnit("commander", side, this.homes[side]);
        }

        isAI(side) {
            return this.players === 1 && side === 1;
        }

        inZone(pos, side) {
            return this.zones[pos] === side + 1;
        }

        aliveSides() {
            return this.sides.filter(side => this.commander(side));
        }

        // ฝ่ายที่เสียผู้บัญชาการออกจากสนามทั้งกองทัพ (มีผลเมื่อเล่น 3 ฝ่าย)
        removeSide(side) {
            this.units = this.units.filter(u => u.side !== side);
            this.bombs = this.bombs.filter(b => b.side !== side);
        }

        //---------------------------------------------------------------------
        // สภาพอากาศ ขึ้นกับเลขรอบเท่านั้น ทุกเครื่องจึงตรงกัน

        // { kind, active, left: อีกกี่รอบจะเปลี่ยน }
        forecast() {
            const { kind, first, every, length } = this.stage.weather;
            if (this.round < first) return { kind, active: false, left: first - this.round };
            const step = (this.round - first) % every;
            const active = step < length;
            return { kind, active, left: (active ? length : every) - step };
        }

        // อากาศแปรปรวนมีผลกับหน่วยชนิดนี้หรือไม่
        stormy(type) {
            return !UNITS[type].radar && this.forecast().active;
        }

        moveOf(type) {
            const u = UNITS[type];
            return u.mv - (u.cls === "air" && this.stormy(type) ? STORM.move : 0);
        }

        stepCost(moveType, pos) {
            const t = this.terrain[pos];
            const mud = moveType === "wheel" && t === "." && this.forecast().active;
            return mud ? STORM.mud : MOVE[moveType][t];
        }

        //---------------------------------------------------------------------
        // การมองเห็น

        sightOf(type, pos) {
            const u = UNITS[type];
            const high = this.terrain[pos] === "m" && u.cls === "person" ? 1 : 0;
            return Math.max(1, u.sight + high - (this.stormy(type) ? STORM.sight : 0));
        }

        tileSeen(side, pos) {
            return !FOG || this.units.some(u => u.side === side &&
                this.inRange(u.pos, pos, this.sightOf(u.type, u.pos)));
        }

        // ฝ่าย side มองเห็นหมากตัวนี้หรือไม่
        sees(side, unit) {
            if (!FOG || unit.side === side || unit.seenBy[side] >= this.round) return true;
            const { stealth } = UNITS[unit.type];
            return this.units.some(u => u.side === side && this.inRange(u.pos, unit.pos,
                stealth ? UNITS[u.type].detect || 1 : this.sightOf(u.type, u.pos)));
        }

        seesBomb(side, bomb) {
            return bomb.side === side || this.units.some(u => u.side === side &&
                UNITS[u.type].detect && this.inRange(u.pos, bomb.pos, UNITS[u.type].detect));
        }

        knownUnits(side) {
            return this.units.filter(u => this.sees(side, u));
        }

        // ช่องที่มีระเบิดของฝ่ายอื่นซึ่งฝ่าย side รู้แล้ว
        knownTraps(side) {
            return this.bombs.filter(b => b.side !== side && this.seesBomb(side, b)).map(b => b.pos);
        }

        resetOrders() {
            this.pending = 0;
            this.ordersLeft = ORDERS || this.stage.orders;
            this.acted = [];
        }

        addUnit(type, side, pos) {
            const unit = { id: this.nextId++, type, side, pos, hp: UNITS[type].hp, seenBy: {} };
            this.units.push(unit);
            return unit;
        }

        roll() {
            return Math.floor(this.random() * 6) + 1;
        }

        // ใช้เทียบว่าทุกเครื่องเห็นสนามเหมือนกัน
        stateText() {
            const units = this.units.map(u => [u.id, u.type, u.side, u.pos, u.hp,
                JSON.stringify(u.seenBy)].join(":"));
            const bombs = this.bombs.map(b => b.side + ":" + b.pos);
            return [units.join(), bombs.join(), this.pending, this.money, this.side, this.round, this.ordersLeft,
                this.terrain.join("")].join("|");
        }

        unitAt(pos) {
            return this.units.find(u => u.pos === pos);
        }

        commander(side) {
            return this.units.find(u => u.side === side && u.type === "commander");
        }

        // หมากที่ยังสั่งได้ในตานี้
        readyUnits() {
            return this.units.filter(u => u.side === this.side && !this.acted.includes(u.id));
        }

        canStand(type, pos) {
            const t = this.terrain[pos];
            const move = UNITS[type].move;
            if (move === "para" && (t === "s" || t === "r")) return false;
            return MOVE[move][t] !== undefined;
        }

        neighbors(pos) {
            const list = [];
            const x = pos % COLS;
            if (x > 0) list.push(pos - 1);
            if (x < COLS - 1) list.push(pos + 1);
            if (pos >= COLS) list.push(pos - COLS);
            if (pos < COLS * (ROWS - 1)) list.push(pos + COLS);
            return list;
        }

        inRange(a, b, range) {
            return REACH[a * COLS * ROWS + b] <= range;
        }

        rangeOf(type, pos) {
            const u = UNITS[type];
            const high = this.terrain[pos] === "m" && u.cls === "person" && u.range > 1;
            return u.range + (high ? 1 : 0);
        }

        // ขยายเส้นทางจากจุดเริ่ม คืนค่า Map ตำแหน่ง -> { cost, prev }
        spread(starts, moveType, limit, blocked) {
            const seen = new Map(starts.map(p => [p, { cost: 0, prev: -1 }]));
            const open = starts.slice();
            while (open.length) {
                let best = 0;
                for (let i = 1; i < open.length; i++) {
                    if (seen.get(open[i]).cost < seen.get(open[best]).cost) best = i;
                }
                const pos = open.splice(best, 1)[0];
                for (const next of this.neighbors(pos)) {
                    const step = this.stepCost(moveType, next);
                    if (step === undefined || blocked(next)) continue;
                    const cost = seen.get(pos).cost + step;
                    if (cost > limit) continue;
                    if (!seen.has(next) || seen.get(next).cost > cost) {
                        seen.set(next, { cost, prev: pos });
                        if (!open.includes(next)) open.push(next);
                    }
                }
            }
            return seen;
        }

        // ช่องที่ไปหยุดได้ รวมช่องเดิม คิดจากสิ่งที่ฝ่าย eyes มองเห็นเท่านั้น
        reachable(unit, eyes = unit.side) {
            const def = UNITS[unit.type];
            const flying = def.move === "air" || def.move === "para";
            const known = this.knownUnits(eyes);
            const taken = new Set(known.map(u => u.pos));
            const enemies = new Set(known.filter(u => u.side !== unit.side).map(u => u.pos));
            const traps = new Set(eyes === unit.side && def.move !== "air" ? this.knownTraps(eyes) : []);
            const seen = this.spread([unit.pos], def.move, this.moveOf(unit.type),
                p => !flying && (enemies.has(p) || traps.has(p)));
            const result = new Map();
            for (const [pos, node] of seen) {
                const free = pos === unit.pos || (!taken.has(pos) && !traps.has(pos));
                if (free && this.canStand(unit.type, pos)) result.set(pos, node);
            }
            result.paths = seen;
            return result;
        }

        pathTo(reach, pos) {
            const path = [];
            for (let p = pos; p >= 0; p = reach.paths.get(p).prev) path.unshift(p);
            return path;
        }

        // เดินทีละช่อง (generator: yield หลังย้ายไปแต่ละช่อง) อาจหยุดก่อนถึงเพราะ
        // ชนศัตรูที่มองไม่เห็น หรือเหยียบระเบิด คืน { blocked, blast }
        *walk(unit, to) {
            const path = this.pathTo(this.reachable(unit), to);
            const { move } = UNITS[unit.type];
            const flying = move === "air" || move === "para";
            const last = path.length - 1;
            const other = pos => this.units.find(u => u.pos === pos && u !== unit);
            const trap = pos => this.bombs.find(b => b.pos === pos && b.side !== unit.side);
            let stop = last;
            let hidden = null;
            for (let i = 1; i <= last; i++) {
                const u = other(path[i]);
                if (u && u.side !== unit.side && (!flying || i === last)) {
                    hidden = u;
                    stop = i - 1;
                    while (stop > 0 && (other(path[stop]) || !this.canStand(unit.type, path[stop]))) stop--;
                    break;
                }
            }
            let bomb = null;
            for (let i = 1; i <= stop && move !== "air"; i++) {
                if (move === "para" && i < stop) continue;
                if (trap(path[i]) && !other(path[i])) {
                    bomb = trap(path[i]);
                    stop = i;
                    break;
                }
            }
            for (let i = 1; i <= stop; i++) {
                unit.pos = path[i];
                yield path[i - 1];
            }
            if (bomb) return { blocked: false, blast: this.explode(bomb, unit) };
            if (hidden) hidden.seenBy[unit.side] = this.round;
            return { blocked: !!hidden, blast: null };
        }

        explode(bomb, unit) {
            this.bombs = this.bombs.filter(b => b !== bomb);
            const rolls = Array.from({ length: BOMB.dice }, () => this.roll());
            return { rolls, owner: bomb.side, ...this.hurt(unit, rolls.reduce((a, b) => a + b, 0), bomb.side) };
        }

        // หลังเดินเสร็จ: ทำสิ่งที่ตั้งใจไว้ ถามผู้เล่น หรือจบคำสั่ง
        decide(unit, { option, done }) {
            const options = this.optionsFrom(unit, unit.pos);
            const wanted = option && options.find(o => o.kind === option.kind && o.pos === option.pos);
            if (wanted) return { option: wanted };
            const attack = options.length > 0 && options[0].kind === "attack";
            if (!options.length || (done && !attack)) return { option: null };
            return { ask: true };
        }

        pendingUnit() {
            return this.units.find(u => u.id === this.pending) || null;
        }

        // ศัตรูที่รู้ตำแหน่งแล้ว และยังมองเห็นเมื่อหมากไปยืนที่ pos
        targetsFrom(unit, pos) {
            if (!UNITS[unit.type].dice) return [];
            return this.contacts(unit, pos, this.rangeOf(unit.type, pos)).filter(u => this.canHit(unit, pos, u));
        }

        // จากช่อง pos ยิงเป้าหมายได้หรือไม่ (ไม่ดูการมองเห็น)
        canHit(unit, pos, target) {
            const { dice, min = 1, cannot = [] } = UNITS[unit.type];
            return dice > 0 && !cannot.includes(UNITS[target.type].cls) &&
                this.inRange(pos, target.pos, this.rangeOf(unit.type, pos)) &&
                !this.inRange(pos, target.pos, min - 1);
        }

        contacts(unit, pos, range) {
            const near = this.units.filter(u => u.side !== unit.side &&
                this.inRange(pos, u.pos, range) && this.sees(unit.side, u));
            const old = unit.pos;
            unit.pos = pos;
            const list = near.filter(u => this.sees(unit.side, u));
            unit.pos = old;
            return list;
        }

        // สิ่งที่ทำได้หลังเดินถึงช่อง pos
        // ถ้ามีศัตรูในระยะ ทำได้แค่ยิงหรือยกเลิก
        optionsFrom(unit, pos) {
            const attacks = this.targetsFrom(unit, pos)
                .map(target => ({ kind: "attack", target, pos: target.pos }));
            if (attacks.length) return attacks;
            const list = [];
            if (unit.type === "spy") {
                for (const u of this.contacts(unit, pos, 1)) list.push({ kind: "spy", target: u, pos: u.pos });
            }
            const helps = { medic: c => c === "person", engineer: c => c !== "person" }[unit.type];
            if (helps) {
                for (const u of this.units) {
                    const def = UNITS[u.type];
                    if (u !== unit && u.side === unit.side && u.hp < def.hp && helps(def.cls) &&
                        this.inRange(pos, u.pos, 1)) {
                        list.push({ kind: "heal", target: u, pos: u.pos });
                    }
                }
            }
            if (unit.type === "engineer") {
                const traps = this.knownTraps(unit.side);
                for (const p of this.neighbors(pos)) {
                    if ("rpd".includes(this.terrain[p])) list.push({ kind: "build", pos: p });
                    if (traps.includes(p)) list.push({ kind: "defuse", pos: p });
                }
            }
            if (this.canBomb(unit)) {
                for (const p of this.neighbors(pos)) {
                    const water = this.terrain[p] === "r" || this.terrain[p] === "s";
                    const known = this.units.some(u => u !== unit && u.pos === p && this.sees(unit.side, u)) ||
                        this.bombs.some(b => b.pos === p && this.seesBomb(unit.side, b));
                    if (!water && !known) list.push({ kind: "bomb", pos: p });
                }
            }
            return list;
        }

        canBomb(unit) {
            return !!UNITS[unit.type].bomber && this.money[unit.side] >= BOMB.cost &&
                this.bombs.filter(b => b.side === unit.side).length < BOMB.limit;
        }

        plant(unit, pos) {
            this.money[unit.side] -= BOMB.cost;
            this.bombs.push({ pos, side: unit.side });
        }

        defuse(pos, side) {
            this.bombs = this.bombs.filter(b => b.pos !== pos || b.side === side);
        }

        // ขโมยเงินและเปิดเผยกองทัพของฝ่ายเป้าหมาย
        spyOn(unit, target) {
            const amount = Math.min(SPY.money, this.money[target.side]);
            this.money[target.side] -= amount;
            this.money[unit.side] += amount;
            for (const u of this.units) {
                if (u.side === target.side) u.seenBy[unit.side] = this.round + SPY.rounds;
            }
            return amount;
        }

        modifier(attacker, target) {
            const def = UNITS[target.type];
            const weather = UNITS[attacker.type].cls === "air" && this.stormy(attacker.type) ? STORM.bonus : 0;
            const bonus = (UNITS[attacker.type].vs[def.cls] || 0) + weather;
            let cover = def.cls === "air" ? 0 : TERRAIN[this.terrain[target.pos]].def;
            if (target.type === "commander" && this.units.some(u => u.side === target.side &&
                u.type !== "commander" && this.inRange(u.pos, target.pos, 1))) {
                cover += GUARD;
            }
            return { bonus, cover };
        }

        expectedDamage(attacker, target) {
            const { bonus, cover } = this.modifier(attacker, target);
            return Math.max(1, UNITS[attacker.type].dice * 3.5 + bonus - cover);
        }

        attack(attacker, target) {
            const def = UNITS[attacker.type];
            const rolls = Array.from({ length: def.dice }, () => this.roll());
            const total = rolls.reduce((a, b) => a + b, 0);
            const { bonus, cover } = this.modifier(attacker, target);
            const near = def.splash ? this.splashed(attacker, target) : [];
            const result = { rolls, bonus, cover,
                ...this.hurt(target, Math.max(1, total + bonus - cover), attacker.side) };
            result.splash = near.filter(u => this.units.includes(u)).map(u => {
                const damage = Math.max(1, Math.floor(total / 2) - this.modifier(attacker, u).cover);
                return { target: u, ...this.hurt(u, damage, attacker.side) };
            });
            if (def.suicide) {
                attacker.hp = 0;
                this.units = this.units.filter(u => u !== attacker);
            }
            return result;
        }

        // ศัตรูบนพื้นที่อยู่ติดกับเป้าหมาย
        splashed(attacker, target) {
            return this.units.filter(u => u !== target && u.side !== attacker.side &&
                UNITS[u.type].cls !== "air" && this.inRange(u.pos, target.pos, 1));
        }

        // ลดพลัง ถ้าตายฝ่าย by ได้เงินรางวัล
        hurt(target, damage, by) {
            target.hp = Math.max(0, target.hp - damage);
            const killed = target.hp === 0;
            let reward = 0;
            if (killed) {
                this.units = this.units.filter(u => u !== target);
                reward = Math.floor(UNITS[target.type].cost / 2);
                this.money[by] += reward;
                if (target.type === "commander" && this.sides.length > 2) this.removeSide(target.side);
            }
            return { damage, killed, reward };
        }

        canCounter(unit, attacker) {
            // ยิงสวนได้เฉพาะศัตรูที่มองเห็น
            return unit.hp > 0 && !UNITS[unit.type].suicide && !UNITS[attacker.type].silent &&
                this.sees(unit.side, attacker) && this.canHit(unit, unit.pos, attacker);
        }

        heal(target) {
            const roll = this.roll();
            const amount = Math.min(roll + 2, UNITS[target.type].hp - target.hp);
            target.hp += amount;
            return { rolls: [roll], amount };
        }

        build(pos) {
            this.terrain[pos] = this.terrain[pos] === "r" ? "b" : "=";
        }

        // ช่องในเขตของฝ่ายนั้นที่วางหมากชนิดนี้ได้
        deployTiles(type, side) {
            const tiles = [];
            const taken = this.knownUnits(side).map(u => u.pos).concat(this.knownTraps(side));
            for (let pos = 0; pos < COLS * ROWS; pos++) {
                if (this.inZone(pos, side) && !taken.includes(pos) && this.canStand(type, pos)) tiles.push(pos);
            }
            return tiles;
        }

        canDeploy(type, side) {
            return this.money[side] >= UNITS[type].cost &&
                this.units.filter(u => u.side === side).length < MAX_UNITS &&
                this.deployTiles(type, side).length > 0;
        }

        deploy(type, side, pos) {
            this.money[side] -= UNITS[type].cost;
            return this.addUnit(type, side, pos);
        }

        // เรียกกำลังเสริมระหว่างรบ คืน null ถ้ามีศัตรูซ่อนอยู่ในช่องนั้น (ไม่เสียเงิน)
        reinforce(type, pos) {
            const hidden = this.unitAt(pos);
            if (!hidden) return this.deploy(type, this.side, pos);
            hidden.seenBy[this.side] = this.round;
            return null;
        }

        refund(unit) {
            this.units = this.units.filter(u => u !== unit);
            this.money[unit.side] += UNITS[unit.type].cost;
        }

        // พักคำสั่งไว้ รอให้ผู้เล่นเลือกว่าจะทำอะไร
        hold(unit, stayed) {
            this.pending = unit.id;
            this.stayed = stayed;
        }

        // จบคำสั่งที่พักไว้ ถ้ายกเลิกโดยยังไม่ได้เดินจะไม่เสียสิทธิ์สั่ง
        finishPending(unit, act) {
            if (!act && this.stayed) this.pending = 0;
            else this.finishOrder(unit);
        }

        finishOrder(unit) {
            this.pending = 0;
            if (unit) this.acted.push(unit.id);
            this.ordersLeft--;
            if (this.ordersLeft <= 0 || this.readyUnits().length === 0) this.endTurn();
        }

        endTurn() {
            const alive = this.aliveSides();
            const next = alive.find(side => side > this.side);
            if (next === undefined) this.round++;
            this.side = next === undefined ? alive[0] : next;
            this.resetOrders();
        }

        armyValue(side) {
            return this.units.filter(u => u.side === side)
                .reduce((sum, u) => sum + UNITS[u.type].cost * u.hp / UNITS[u.type].hp, 0);
        }

        // null = ยังไม่จบ, side: ฝ่ายที่ชนะ
        outcome() {
            const alive = this.aliveSides();
            if (alive.length === 1) return { side: alive[0], reason: "commander" };
            if (this.round > ROUND_LIMIT) {
                const side = alive.reduce((a, b) => (this.armyValue(b) > this.armyValue(a) ? b : a));
                return { side, reason: "time" };
            }
            return null;
        }

        //---------------------------------------------------------------------
        // AI

        randomBuy(side) {
            const list = Object.entries(this.stage.buys).filter(([t]) => this.canDeploy(t, side));
            let n = Math.random() * list.reduce((sum, [, w]) => sum + w, 0);
            for (const [type, weight] of list) {
                n -= weight;
                if (n <= 0) return type;
            }
            return null;
        }

        buyArmy(side) {
            for (let type; (type = this.randomBuy(side)); ) {
                const tiles = this.deployTiles(type, side);
                this.deploy(type, side, tiles[rand(tiles.length)]);
            }
        }

        value(unit) {
            return unit.type === "commander" ? COMMANDER_VALUE : UNITS[unit.type].cost;
        }

        // ระยะเดินจากทุกช่องไปยังจุดที่ยิงผู้บัญชาการศัตรูคนใดก็ได้
        distanceField(type, goals) {
            const starts = [];
            for (let p = 0; p < COLS * ROWS; p++) {
                if (this.canStand(type, p) && goals.some(g => this.inRange(p, g, UNITS[type].range))) {
                    starts.push(p);
                }
            }
            return this.spread(starts, UNITS[type].move, Infinity, () => false);
        }

        // ความเสียหายที่คาดว่าจะโดนในตาหน้าถ้าไปยืนที่ pos
        dangerAt(unit, pos, foes = this.knownUnits(unit.side)) {
            const x = pos % COLS;
            const y = Math.floor(pos / COLS);
            const moved = { ...unit, pos };
            let worst = 0;
            for (const e of foes) {
                const def = UNITS[e.type];
                if (e.side === unit.side || !def.dice || (def.cannot || []).includes(UNITS[unit.type].cls)) continue;
                const d = Math.abs((e.pos % COLS) - x) + Math.abs(Math.floor(e.pos / COLS) - y);
                if (d <= this.moveOf(e.type) + def.range) worst = Math.max(worst, this.expectedDamage(e, moved));
            }
            return worst * (UNITS[unit.type].stealth ? 0.4 : 1);
        }

        damageScore(attacker, target) {
            const damage = this.expectedDamage(attacker, target);
            const ratio = Math.min(1, damage / target.hp);
            const kill = damage >= target.hp ? 0.6 : 0;
            return this.value(target) * (ratio * 0.6 + kill);
        }

        // ตำแหน่งที่คาดว่าผู้บัญชาการฝ่าย foe อยู่ ไม่แอบดูข้อมูลที่มองไม่เห็น
        suspect(side, foe) {
            const key = side + "/" + foe;
            const boss = this.commander(foe);
            if (this.sees(side, boss)) {
                this.guess[key] = boss.pos;
            } else if (this.guess[key] === undefined) {
                this.guess[key] = this.homes[foe];
            } else if (this.tileSeen(side, this.guess[key])) {
                // ไปถึงแล้วไม่เจอ ลองหาช่องที่ยังไม่เห็นซึ่งใกล้ที่สุด
                let best = Infinity;
                const from = this.guess[key];
                for (let p = 0; p < COLS * ROWS; p++) {
                    if (!this.canStand("commander", p) || this.tileSeen(side, p)) continue;
                    const far = Math.abs(p % COLS - from % COLS) +
                        Math.abs(Math.floor(p / COLS) - Math.floor(from / COLS)) + Math.random();
                    if (far < best) {
                        best = far;
                        this.guess[key] = p;
                    }
                }
            }
            return this.guess[key];
        }

        optionScore(unit, to, option) {
            const { kind, target } = option;
            if (kind === "attack") {
                let score = this.damageScore(unit, target);
                const damage = this.expectedDamage(unit, target);
                const moved = { ...unit, pos: to };
                if (UNITS[unit.type].splash) {
                    for (const u of this.splashed(unit, target)) {
                        if (this.sees(unit.side, u)) score += this.damageScore(unit, u) * 0.4;
                    }
                }
                if (UNITS[unit.type].suicide) score -= this.value(unit) * 0.5;
                if (damage < target.hp && this.canCounter(target, moved)) {
                    const hurt = this.expectedDamage(target, moved);
                    score -= this.value(unit) * 0.5 * Math.min(1, hurt / unit.hp);
                }
                return score;
            }
            if (kind === "heal") {
                const max = UNITS[target.type].hp;
                return this.value(target) * 0.6 * Math.min(5.5, max - target.hp) / max;
            }
            if (kind === "spy") return target.seenBy[unit.side] >= this.round ? 60 : 150;
            return { bomb: 12, defuse: 40 }[kind] || -20;
        }

        // จำนวนช่องที่จะเห็นเพิ่มถ้าไปยืนที่ pos
        newSight(unit, pos, dark) {
            const sight = this.sightOf(unit.type, pos);
            return dark.filter(p => this.inRange(pos, p, sight)).length;
        }

        chooseOrder(side, noise = 0) {
            let best = null;
            const consider = (score, order) => {
                const total = score + Math.random() * noise;
                if (!best || total > best.score) best = { score: total, ...order };
            };
            const waiting = this.pendingUnit();
            if (waiting) {
                const options = this.optionsFrom(waiting, waiting.pos);
                if (!options.length || options[0].kind !== "attack") consider(0, { act: null });
                for (const act of options) consider(this.optionScore(waiting, waiting.pos, act), { act });
                return best;
            }
            const goals = this.aliveSides().filter(s => s !== side).map(s => this.suspect(side, s));
            const fields = {};
            const foes = this.knownUnits(side);
            const dark = [];
            for (let p = 0; p < COLS * ROWS; p++) if (!this.tileSeen(side, p)) dark.push(p);
            for (const unit of this.readyUnits()) {
                const def = UNITS[unit.type];
                const boss = unit.type === "commander";
                const field = fields[unit.type] || (fields[unit.type] = this.distanceField(unit.type, goals));
                const distance = p => (field.has(p) ? field.get(p).cost : 99);
                const push = def.dice ? 22 : unit.type === "spy" ? 16 : 5;
                const dangerNow = this.dangerAt(unit, unit.pos, foes);
                for (const to of this.reachable(unit).keys()) {
                    const danger = this.dangerAt(unit, to, foes);
                    const risk = this.value(unit) * (boss ? 0.5 : 0.25) / unit.hp;
                    let base = (dangerNow - danger) * risk;
                    // หน่วยสนับสนุนไม่บุกนำ ผู้บัญชาการอยู่กับที่
                    if (!boss) base += (distance(unit.pos) - distance(to)) * push;
                    if (def.detect && def.sight >= 4) base += this.newSight(unit, to, dark) * 2;
                    const options = this.optionsFrom(unit, to);
                    if (!options.length || options[0].kind !== "attack") {
                        consider(base, { unit, to, option: null, done: true });
                    }
                    for (const option of options) {
                        consider(base + this.optionScore(unit, to, option), { unit, to, option, done: true });
                    }
                }
            }
            // เรียกกำลังเสริมเมื่อไม่มีตาเดินที่ดีกว่า
            const type = this.randomBuy(side);
            if (type) {
                const tiles = this.deployTiles(type, side);
                consider(UNITS[type].cost * 0.25, { deploy: type, to: tiles[rand(tiles.length)] });
            }
            return best;
        }

        //---------------------------------------------------------------------
        // แปลงคำสั่งเพื่อส่งข้ามเครื่อง

        encodeOrder(order) {
            if (order.pass) return { pass: true };
            if (order.surrender) return { surrender: true };
            if (order.deploy) return { deploy: order.deploy, to: order.to };
            const plain = option => (option ? { kind: option.kind, pos: option.pos } : null);
            if (order.act !== undefined) return { act: plain(order.act) };
            return { unit: order.unit.id, to: order.to, option: plain(order.option), done: !!order.done };
        }

        // คืน null ถ้าคำสั่งผิดกติกา
        decodeOrder(data) {
            if (!data || typeof data !== "object") return null;
            if (data.pass) return { pass: true };
            if (data.surrender) return { surrender: true };
            const waiting = this.pendingUnit();
            if (waiting) {
                if (data.act === undefined) return null;
                const options = this.optionsFrom(waiting, waiting.pos);
                if (data.act) {
                    const act = options.find(o => o.kind === data.act.kind && o.pos === data.act.pos);
                    return act ? { act } : null;
                }
                return { act: null };
            }
            if (data.deploy) {
                const legal = SHOP.includes(data.deploy) && this.canDeploy(data.deploy, this.side) &&
                    this.deployTiles(data.deploy, this.side).includes(data.to);
                return legal ? { deploy: data.deploy, to: data.to } : null;
            }
            const unit = this.readyUnits().find(u => u.id === data.unit);
            if (!unit || !this.reachable(unit).has(data.to)) return null;
            // สิ่งที่ตั้งใจทำจะถูกตรวจอีกครั้งหลังเดินเสร็จ
            return { unit, to: data.to, option: data.option || null, done: !!data.done };
        }

        exportArmy(side) {
            return this.units.filter(u => u.side === side && u.type !== "commander").map(u => [u.type, u.pos]);
        }

        // วางกองทัพที่ได้รับมา คืน false ถ้าเกินเงินหรือวางผิดที่
        importArmy(side, army) {
            if (!Array.isArray(army) || army.length === 0) return false;
            return army.every(item => {
                if (!Array.isArray(item)) return false;
                const [type, pos] = item;
                if (!SHOP.includes(type) || !this.canDeploy(type, side) ||
                    !this.deployTiles(type, side).includes(pos)) {
                    return false;
                }
                this.deploy(type, side, pos);
                return true;
            });
        }

        // ทำตามคำสั่งทันทีโดยไม่มีภาพ (ใช้ทดสอบ)
        resolve(order) {
            if (order.deploy) {
                this.finishOrder(this.reinforce(order.deploy, order.to));
                return;
            }
            const unit = order.unit || this.pendingUnit();
            let option = order.act;
            if (!order.unit) {
                if (option) this.apply(unit, option);
                this.finishPending(unit, option);
                return;
            }
            const stayed = order.to === unit.pos;
            const steps = this.walk(unit, order.to);
            let step = steps.next();
            while (!step.done) step = steps.next();
            const next = step.value.blast ? { option: null } : this.decide(unit, order);
            if (next.ask) {
                this.hold(unit, stayed);
                return;
            }
            option = next.option;
            if (option) this.apply(unit, option);
            this.finishOrder(unit);
        }

        apply(unit, { kind, target, pos }) {
            if (kind === "attack") {
                this.attack(unit, target);
                if (this.canCounter(target, unit)) this.attack(target, unit);
            } else if (kind === "heal") {
                this.heal(target);
            } else if (kind === "build") {
                this.build(pos);
            } else if (kind === "bomb") {
                this.plant(unit, pos);
            } else if (kind === "defuse") {
                this.defuse(pos, unit.side);
            } else if (kind === "spy") {
                this.spyOn(unit, target);
            }
        }
    }

    window.OccupationWar = { WarEngine, UNITS, STAGES, parseField };

    //=========================================================================
    // ความคืบหน้า เก็บรวมกับไฟล์ตั้งค่า

    // ระดับความยากของ AI: money = ตัวคูณเงินศัตรู  noise = ความผิดพลาดในการเลือกคำสั่ง (คูณและบวกกับค่าของสมรภูมิ)
    const LEVELS = [
        { name: "ง่าย", note: "ศัตรูเงินน้อย และตัดสินใจพลาดบ่อย", color: 24, fill: "#2f8a3f", money: 0.6, noise: 1.5, extra: 60 },
        { name: "ปานกลาง", note: "ศัตรูมาตรฐานของแต่ละสมรภูมิ", color: 6, fill: "#a8791f", money: 1, noise: 1, extra: 0 },
        { name: "ยาก", note: "ศัตรูเงินมาก และแทบไม่พลาด", color: 2, fill: "#b0432f", money: 1.65, noise: 0.2, extra: 0 }
    ];
    const stageAt = (index, level) => {
        const stage = STAGES[index];
        const { money, noise, extra } = LEVELS[level];
        return {
            ...stage,
            enemy: Math.round(stage.enemy * money / 50) * 50,
            noise: stage.noise * noise + extra
        };
    };

    ConfigManager.warLevel = 1; // ระดับที่เลือกครั้งล่าสุด
    ConfigManager.warStars = {}; // สมรภูมิ -> ดาว (ระดับสูงสุดที่ชนะ 1-3)
    ConfigManager.warMusicVolume = 100; // ระดับเสียงเพลงก่อนกดปิด
    const _makeData = ConfigManager.makeData;
    ConfigManager.makeData = function() {
        const config = _makeData.call(this);
        config.warLevel = this.warLevel;
        config.warStars = this.warStars;
        config.warMusicVolume = this.warMusicVolume;
        return config;
    };
    const _applyData = ConfigManager.applyData;
    ConfigManager.applyData = function(config) {
        _applyData.call(this, config);
        this.warLevel = LEVELS[config.warLevel] ? config.warLevel : 1;
        this.warStars = config.warStars || {};
        // ข้อมูลเก่าที่ชนะไว้ก่อนมีระดับความยาก นับเป็นปานกลาง
        if (!config.warStars && Array.isArray(config.warCleared)) {
            for (const i of config.warCleared) this.warStars[i] = 2;
        }
        this.warMusicVolume = Number(config.warMusicVolume) || 100;
    };

    const playSe = (name, volume = 80, pitch = 100) =>
        AudioManager.playSe({ name, volume, pitch, pan: 0 });
    const FIRE_SE = {
        tank: "Explosion1", ship: "Explosion1", plane: "Explosion2", heli: "Gun3", commando: "Gun2",
        jeep: "Gun3", sniper: "Gun2", engineer: "Explosion1", rocketeer: "Explosion1", buggy: "Gun3",
        amtrac: "Gun3", aa: "Gun3", mlrs: "Explosion3", howitzer: "Explosion2", gunboat: "Gun3",
        destroyer: "Gun3", sub: "Explosion1", fighter: "Gun3", drone: "Explosion2"
    };

    //=========================================================================
    // วาดแผนที่จากไทล์ของ RPG Maker

    const TILE = 48;
    const HALF = TILE / 2;
    const loadTiles = tilesetId =>
        $dataTilesets[tilesetId].tilesetNames.map(name => ImageManager.loadTileset(name));

    // tiles: ภาพของไทล์เซ็ตตามลำดับ A1, A2, A3, A4, A5, B, C, D, E
    const drawTile = (dest, tiles, id, x, y) => {
        if (!Tilemap.isVisibleTile(id)) return;
        if (!Tilemap.isAutotile(id)) {
            const sheet = Tilemap.isTileA5(id) ? 4 : 5 + Math.floor(id / 256);
            const sx = ((Math.floor(id / 128) % 2) * 8 + (id % 8)) * TILE;
            const sy = (Math.floor((id % 256) / 8) % 16) * TILE;
            dest.blt(tiles[sheet], sx, sy, TILE, TILE, x, y);
            return;
        }
        const kind = Tilemap.getAutotileKind(id);
        const tx = kind % 8;
        const ty = Math.floor(kind / 8);
        let sheet = 1;
        let bx = tx * 2;
        let by = (ty - 2) * 3;
        let table = Tilemap.FLOOR_AUTOTILE_TABLE;
        if (Tilemap.isTileA1(id)) {
            sheet = 0;
            if (kind < 4) {
                bx = kind < 2 ? 0 : 6;
                by = (kind % 2) * 3;
            } else {
                bx = Math.floor(tx / 4) * 8 + (kind % 2) * 6;
                by = ty * 6 + (Math.floor(tx / 2) % 2) * 3;
                if (kind % 2) table = Tilemap.WATERFALL_AUTOTILE_TABLE;
            }
        } else if (!Tilemap.isTileA2(id)) {
            return; // ไทล์กำแพงและหลังคา (A3, A4) ไม่มีในไทล์เซ็ต Overworld
        }
        const quarters = table[Tilemap.getAutotileShape(id)] || [];
        quarters.forEach(([qx, qy], i) => {
            dest.blt(tiles[sheet], (bx * 2 + qx) * HALF, (by * 2 + qy) * HALF, HALF, HALF,
                x + (i % 2) * HALF, y + Math.floor(i / 2) * HALF);
        });
    };

    // นาข้าว: วาดทับไทล์เดิมให้เห็นน้ำและต้นข้าวชัดเจน
    const drawPaddy = (b, x, y) => {
        b.fillRect(x, y, TILE, TILE, "#8a6b3a");
        b.fillRect(x + 3, y + 3, TILE - 6, TILE - 6, "#5f9fb0");
        for (let row = 0; row < 3; row++) {
            for (let col = 0; col < 4; col++) {
                const px = x + 8 + col * 10;
                const py = y + 8 + row * 13;
                b.fillRect(px, py, 2, 8, "#2f8a2f");
                b.fillRect(px - 3, py + 1, 2, 6, "#6fd04a");
                b.fillRect(px + 3, py + 1, 2, 6, "#6fd04a");
            }
        }
    };

    const drawField = (dest, data, tiles, cols = COLS, rows = ROWS) => {
        const size = cols * rows;
        dest.clear();
        for (let pos = 0; pos < size; pos++) {
            const x = (pos % cols) * TILE;
            const y = Math.floor(pos / cols) * TILE;
            let top = null;
            for (let z = 0; z < 4; z++) {
                drawTile(dest, tiles, data[z * size + pos], x, y);
                top = tileTerrain(data[z * size + pos]) || top;
            }
            if (top === "p") drawPaddy(dest, x, y);
            dest.strokeRect(x, y, TILE, TILE, "rgba(0, 0, 0, 0.18)");
        }
    };

    //=========================================================================
    // วาดตัวหมาก (พื้นที่ 100 x 100 หันหน้าไปทางขวา)

    const SIDE_COLORS = [
        { main: "#3f7fd6", dark: "#1f4480", light: "#a9cdfb" },
        { main: "#d64a3f", dark: "#7f1f1a", light: "#fbb9a9" },
        { main: "#f0b21e", dark: "#7a5206", light: "#ffe9a0" }
    ];
    const SIDE_TEXT = [4, 18, 6]; // สีข้อความของแต่ละฝ่าย
    const DIE_COLORS = ["#eaf3ff", "#ffece8", "#fff6d6"];
    const INK = "#1b1b22";
    const SKIN = "#f3c9a0";

    const pen = c => {
        const paint = fill => {
            c.fillStyle = fill;
            c.fill();
            c.stroke();
        };
        return {
            poly(fill, ...points) {
                c.beginPath();
                points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
                c.closePath();
                paint(fill);
            },
            box(fill, x, y, w, h) {
                c.beginPath();
                c.rect(x, y, w, h);
                paint(fill);
            },
            oval(fill, x, y, rx, ry = rx, from = 0, to = Math.PI * 2) {
                c.beginPath();
                c.ellipse(x, y, rx, ry, 0, from, to);
                c.closePath();
                paint(fill);
            },
            line(color, width, ...points) {
                c.save();
                c.beginPath();
                points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
                c.strokeStyle = color;
                c.lineWidth = width;
                c.stroke();
                c.restore();
            }
        };
    };

    const drawSoldier = (p, k, helmet) => {
        p.box(k.dark, 34, 74, 11, 16);
        p.box(k.dark, 50, 74, 11, 16);
        p.poly(k.main, [32, 48], [64, 48], [66, 78], [30, 78]);
        p.oval(SKIN, 48, 34, 14);
        p.oval(helmet, 48, 30, 17, 15, Math.PI, 0);
        p.line(INK, 3, [55, 34], [55, 38]);
    };
    const drawRifle = (p, length) => {
        p.line(INK, 6, [40, 62], [40 + length, 56]);
        p.line(INK, 6, [44, 61], [42, 70]);
        p.oval(SKIN, 56, 60, 5);
    };

    const ART = {
        commander(p, k) {
            p.box(k.dark, 34, 74, 11, 16);
            p.box(k.dark, 50, 74, 11, 16);
            p.poly(k.main, [28, 46], [68, 46], [66, 78], [30, 78]);
            p.line("#ffd84a", 4, [48, 50], [48, 76]);
            p.oval(SKIN, 48, 34, 14);
            p.poly(k.dark, [28, 24], [36, 12], [60, 12], [68, 24]);
            p.box("#ffd84a", 32, 24, 34, 5);
            const star = [];
            for (let i = 0; i < 10; i++) {
                const r = i % 2 ? 5 : 12;
                const a = -Math.PI / 2 + i * Math.PI / 5;
                star.push([80 + Math.cos(a) * r, 26 + Math.sin(a) * r]);
            }
            p.poly("#ffd84a", ...star);
        },
        infantry(p, k) {
            drawSoldier(p, k, "#6d7d45");
            drawRifle(p, 44);
        },
        marine(p, k) {
            drawSoldier(p, k, "#ffffff");
            p.box("#ffffff", 34, 12, 28, 8);
            p.line("#ffffff", 4, [34, 50], [48, 62], [62, 50]);
            drawRifle(p, 40);
        },
        airman(p, k) {
            p.line(INK, 2, [12, 30], [40, 56]);
            p.line(INK, 2, [84, 30], [56, 56]);
            p.oval(k.light, 48, 30, 40, 24, Math.PI, 0);
            p.line(k.main, 6, [48, 8], [48, 28]);
            p.box(k.dark, 38, 78, 8, 13);
            p.box(k.dark, 50, 78, 8, 13);
            p.poly(k.main, [36, 56], [60, 56], [62, 80], [34, 80]);
            p.oval(SKIN, 48, 45, 11);
            p.oval("#8a6a3c", 48, 42, 13, 11, Math.PI, 0);
            p.line(INK, 5, [48, 66], [80, 60]);
        },
        sniper(p, k) {
            p.poly(k.dark, [8, 82], [16, 68], [48, 64], [52, 82]);
            p.poly(k.main, [30, 80], [40, 58], [62, 60], [62, 80]);
            p.oval(SKIN, 58, 50, 11);
            p.oval("#4d6b34", 56, 46, 15, 14, Math.PI * 0.85, Math.PI * 0.05);
            p.line(INK, 6, [46, 68], [98, 60]);
            p.line(INK, 6, [64, 58], [76, 56]);
            p.line(INK, 3, [82, 64], [78, 82]);
        },
        engineer(p, k) {
            drawSoldier(p, k, "#ffc933");
            p.box("#ffc933", 28, 28, 42, 5);
            p.line("#b9c0c8", 8, [58, 72], [80, 42]);
            p.oval("#b9c0c8", 82, 38, 9);
            p.oval(INK, 85, 34, 3);
            p.oval(SKIN, 62, 64, 5);
        },
        medic(p, k) {
            drawSoldier(p, k, "#ffffff");
            p.line("#e02c2c", 6, [48, 17], [48, 28]);
            p.line("#e02c2c", 6, [42, 23], [54, 23]);
            p.box("#ffffff", 62, 56, 28, 24);
            p.line("#e02c2c", 7, [76, 60], [76, 76]);
            p.line("#e02c2c", 7, [68, 68], [84, 68]);
        },
        jeep(p, k) {
            p.poly(k.light, [36, 48], [44, 28], [62, 28], [68, 48]);
            p.poly(k.main, [8, 48], [70, 48], [92, 54], [94, 72], [8, 72]);
            p.box(k.dark, 14, 38, 12, 12);
            p.line(INK, 5, [28, 26], [54, 22]);
            p.line(INK, 5, [36, 25], [36, 46]);
            for (const x of [26, 76]) {
                p.oval("#2d2d33", x, 74, 13);
                p.oval("#a9adb5", x, 74, 5);
            }
        },
        tank(p, k) {
            p.box(k.dark, 64, 36, 34, 7);
            p.poly(k.main, [28, 50], [34, 28], [62, 28], [70, 50]);
            p.oval(k.dark, 46, 27, 9, 5);
            p.poly(k.main, [8, 62], [18, 48], [82, 48], [94, 62]);
            p.poly("#3a3a40", [6, 62], [94, 62], [84, 86], [16, 86]);
            for (const x of [22, 40, 58, 76]) p.oval("#a9adb5", x, 73, 7);
        },
        ship(p, k) {
            p.line(INK, 4, [46, 12], [46, 36]);
            p.poly(k.light, [46, 12], [66, 18], [46, 24]);
            p.box("#c9ced6", 32, 34, 30, 14);
            p.box("#e5e8ed", 24, 46, 46, 14);
            for (const x of [32, 44, 56]) p.oval(INK, x, 53, 2.5);
            p.line(INK, 6, [74, 54], [94, 46]);
            p.poly(k.main, [4, 58], [96, 58], [82, 82], [16, 82]);
            p.line("#ffffff", 4, [12, 70], [88, 70]);
        },
        heli(p, k) {
            p.poly(k.dark, [6, 40], [44, 46], [44, 56], [8, 48]);
            p.line(INK, 4, [8, 32], [8, 54]);
            p.oval(k.main, 58, 54, 27, 19);
            p.oval(k.light, 72, 50, 11, 11);
            p.line(INK, 4, [58, 34], [58, 24]);
            p.line(INK, 5, [18, 23], [98, 23]);
            p.line(INK, 4, [38, 84], [84, 84]);
            p.line(INK, 3, [50, 72], [48, 84]);
            p.line(INK, 3, [68, 72], [70, 84]);
        },
        plane(p, k) {
            p.poly(k.dark, [40, 50], [58, 50], [38, 12], [26, 12]);
            p.poly(k.dark, [40, 54], [58, 54], [38, 92], [26, 92]);
            p.poly(k.dark, [6, 32], [16, 32], [26, 52], [16, 72], [6, 72]);
            p.poly(k.main, [6, 46], [70, 42], [96, 52], [70, 62], [6, 58]);
            p.oval(k.light, 70, 52, 9, 5);
        },
        scout(p, k) {
            drawSoldier(p, k, "#8a6a3c");
            p.box("#2d2d33", 52, 28, 12, 9);
            p.box("#2d2d33", 66, 28, 12, 9);
            p.oval("#9fe3ff", 79, 32, 3, 5);
            p.line(SKIN, 6, [60, 60], [66, 40]);
        },
        recon(p, k) {
            p.poly(k.dark, [44, 48], [56, 48], [50, 8], [40, 8]);
            p.poly(k.dark, [44, 56], [56, 56], [50, 96], [40, 96]);
            p.poly(k.main, [8, 48], [80, 45], [94, 52], [80, 59], [8, 56]);
            p.poly(k.dark, [6, 38], [14, 38], [20, 52], [14, 66], [6, 66]);
            p.oval("#e5e8ed", 52, 52, 17);
            p.oval("#9fe3ff", 52, 52, 8);
        },
        spy(p, k) {
            p.box(INK, 36, 78, 9, 12);
            p.box(INK, 50, 78, 9, 12);
            p.poly("#4a4650", [32, 46], [64, 46], [70, 82], [26, 82]);
            p.poly(k.main, [42, 46], [54, 46], [48, 66]);
            p.oval(SKIN, 48, 34, 13);
            p.line(INK, 6, [42, 34], [62, 34]);
            p.poly("#3a3640", [34, 24], [38, 10], [60, 10], [64, 24]);
            p.box("#3a3640", 26, 22, 46, 5);
            p.box("#8a6a3c", 68, 62, 22, 17);
        },
        commando(p, k) {
            drawSoldier(p, k, "#23262b");
            p.poly("#23262b", [35, 36], [62, 36], [58, 48], [40, 48]);
            p.line(k.light, 5, [32, 27], [64, 27]);
            p.poly(k.light, [32, 25], [20, 20], [22, 34]);
            drawRifle(p, 40);
            p.line("#d9dee5", 5, [30, 70], [18, 54]);
        },
        rocketeer(p, k) {
            drawSoldier(p, k, "#6d7d45");
            p.line(INK, 14, [18, 58], [82, 44]);
            p.line("#7d8a5a", 9, [18, 58], [82, 44]);
            p.poly("#d9483b", [80, 37], [98, 41], [83, 52]);
            p.oval(SKIN, 54, 56, 5);
        },
        buggy(p, k) {
            p.line(INK, 5, [22, 56], [38, 28], [60, 28], [74, 56]);
            p.oval(SKIN, 50, 42, 7);
            p.poly(k.main, [10, 56], [84, 56], [94, 66], [84, 74], [14, 74]);
            p.line(INK, 5, [36, 24], [66, 20]);
            for (const x of [24, 76]) {
                p.oval("#2d2d33", x, 74, 16);
                p.oval("#e0b45c", x, 74, 7);
            }
        },
        amtrac(p, k) {
            p.line(INK, 5, [56, 32], [86, 28]);
            p.box(k.dark, 40, 26, 22, 14);
            p.poly(k.main, [6, 42], [78, 40], [96, 56], [82, 72], [12, 72]);
            p.box("#9fe3ff", 66, 46, 12, 7);
            for (const x of [24, 42, 60, 76]) p.oval("#2d2d33", x, 74, 8);
            p.line("#7fd0ff", 5, [4, 86], [20, 82], [36, 88], [52, 82], [68, 88], [84, 82], [96, 86]);
        },
        aa(p, k) {
            for (const y of [0, 9]) p.line(INK, 6, [44, 40 + y], [86, 10 + y]);
            p.poly(k.main, [24, 54], [30, 34], [54, 32], [60, 54]);
            p.oval(k.light, 24, 24, 13, 8);
            p.line(INK, 4, [24, 32], [30, 40]);
            p.poly(k.dark, [8, 62], [16, 52], [80, 52], [92, 62]);
            p.poly("#3a3a40", [6, 62], [94, 62], [84, 84], [16, 84]);
            for (const x of [24, 42, 60, 76]) p.oval("#a9adb5", x, 73, 7);
        },
        mlrs(p, k) {
            p.poly("#59606b", [6, 44], [54, 16], [64, 32], [16, 60]);
            for (const [x, y] of [[53, 22], [58, 30]]) p.oval("#d9483b", x, y, 5);
            p.line(INK, 3, [10, 50], [58, 23]);
            p.poly(k.main, [66, 66], [66, 38], [84, 38], [94, 54], [94, 66]);
            p.poly("#9fe3ff", [74, 43], [83, 43], [88, 53], [74, 53]);
            p.box(k.dark, 6, 60, 88, 12);
            for (const x of [18, 38, 80]) {
                p.oval("#2d2d33", x, 77, 11);
                p.oval("#a9adb5", x, 77, 4);
            }
        },
        howitzer(p, k) {
            p.line(INK, 11, [46, 42], [96, 14]);
            p.line("#8b929c", 6, [46, 42], [94, 15]);
            p.poly(k.main, [14, 56], [18, 30], [54, 30], [64, 56]);
            p.poly(k.dark, [6, 62], [12, 52], [84, 52], [94, 62]);
            p.poly("#3a3a40", [6, 62], [94, 62], [84, 86], [16, 86]);
            for (const x of [22, 40, 58, 76]) p.oval("#a9adb5", x, 73, 7);
        },
        radar(p, k) {
            p.line(INK, 5, [32, 50], [32, 34]);
            p.poly(k.light, [8, 8], [30, 12], [52, 34], [34, 40], [12, 26]);
            p.line(INK, 3, [30, 26], [48, 12]);
            p.oval("#ffd84a", 49, 11, 4);
            p.box(k.main, 8, 48, 54, 20);
            p.poly(k.main, [64, 68], [64, 40], [82, 40], [94, 56], [94, 68]);
            p.poly("#9fe3ff", [72, 45], [81, 45], [87, 55], [72, 55]);
            for (const x of [24, 78]) {
                p.oval("#2d2d33", x, 74, 12);
                p.oval("#a9adb5", x, 74, 5);
            }
        },
        gunboat(p, k) {
            p.line(INK, 3, [40, 22], [40, 40]);
            p.poly(k.light, [40, 22], [56, 27], [40, 32]);
            p.poly("#e5e8ed", [28, 58], [34, 40], [58, 40], [64, 58]);
            p.box("#9fe3ff", 40, 45, 16, 7);
            p.line(INK, 5, [70, 54], [90, 48]);
            p.poly(k.main, [8, 58], [96, 56], [78, 78], [16, 78]);
        },
        destroyer(p, k) {
            for (const x of [20, 29, 38]) p.line("#d9483b", 6, [x, 48], [x + 12, 22]);
            p.box("#c9ced6", 48, 30, 20, 28);
            p.oval(k.light, 58, 22, 13, 7);
            p.box("#9fe3ff", 52, 37, 13, 6);
            p.line(INK, 5, [74, 52], [94, 40]);
            p.box("#8b929c", 14, 46, 32, 12);
            p.poly(k.dark, [2, 58], [98, 56], [82, 82], [14, 82]);
            p.line("#ffffff", 3, [12, 70], [86, 70]);
        },
        sub(p, k) {
            p.line(INK, 4, [54, 34], [54, 14], [66, 14]);
            p.box(k.dark, 42, 32, 24, 18);
            p.poly(k.dark, [4, 44], [16, 58], [4, 74]);
            p.oval(k.main, 52, 60, 42, 16);
            for (const x of [40, 56, 72]) p.oval("#9fe3ff", x, 58, 4);
            p.line("#7fd0ff", 5, [4, 84], [22, 79], [40, 85], [58, 79], [76, 85], [96, 80]);
        },
        fighter(p, k) {
            p.poly("#d9483b", [36, 22], [58, 22], [62, 26], [36, 27]);
            p.poly("#d9483b", [36, 82], [58, 82], [62, 78], [36, 77]);
            p.poly(k.dark, [22, 52], [66, 50], [28, 14], [18, 14]);
            p.poly(k.dark, [22, 52], [66, 54], [28, 90], [18, 90]);
            p.poly(k.light, [6, 34], [18, 44], [18, 60], [6, 70]);
            p.poly(k.main, [8, 45], [62, 43], [99, 52], [62, 61], [8, 59]);
            p.oval("#9fe3ff", 68, 52, 11, 5);
        },
        drone(p, k) {
            for (const [x, y] of [[20, 26], [80, 26], [20, 78], [80, 78]]) {
                p.line(INK, 5, [50, 52], [x, y]);
                p.oval("rgba(220, 230, 240, 0.75)", x, y, 17, 6);
            }
            p.oval(k.main, 50, 52, 19, 15);
            p.oval("#d9483b", 50, 56, 7);
            p.line(INK, 3, [50, 40], [50, 30]);
        }
    };

    const drawBomb = (b, x, y, color) => {
        b.drawCircle(x + 24, y + 28, 12, INK);
        b.drawCircle(x + 24, y + 28, 9, color);
        b.drawCircle(x + 24, y + 28, 4, INK);
        b.fillRect(x + 22, y + 9, 4, 9, INK);
        b.drawCircle(x + 24, y + 9, 3, "#ffd84a");
    };

    const makeUnitBitmap = (type, side, size) => {
        const bitmap = new Bitmap(size, size);
        const c = bitmap.context;
        c.save();
        if (side === 1) {
            c.translate(size, 0);
            c.scale(-1, 1);
        }
        c.scale(size / 100, size / 100);
        c.strokeStyle = INK;
        c.lineWidth = 3;
        c.lineJoin = "round";
        c.lineCap = "round";
        ART[type](pen(c), SIDE_COLORS[side]);
        c.restore();
        bitmap.baseTexture.update();
        return bitmap;
    };

    const PIPS = {
        1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8]
    };
    const drawDie = (bitmap, x, y, size, value, side) => {
        bitmap.fillRect(x, y, size, size, INK);
        bitmap.fillRect(x + 2, y + 2, size - 4, size - 4, DIE_COLORS[side]);
        for (const i of PIPS[value]) {
            bitmap.drawCircle(x + size * (0.25 + (i % 3) * 0.25),
                y + size * (0.25 + Math.floor(i / 3) * 0.25), size * 0.09, SIDE_COLORS[side].dark);
        }
    };

    //=========================================================================
    // Sprite_WarUnit

    class Sprite_WarUnit extends Sprite {
        constructor(unit, bitmap) {
            super();
            this.unit = unit;
            this._base = new Sprite(new Bitmap(TILE, TILE));
            const k = SIDE_COLORS[unit.side];
            const c = this._base.bitmap.context;
            c.beginPath();
            c.ellipse(TILE / 2, 37, 20, 8, 0, 0, Math.PI * 2);
            c.fillStyle = k.light;
            c.strokeStyle = k.dark;
            c.lineWidth = 2;
            c.globalAlpha = 0.85;
            c.fill();
            c.stroke();
            this._base.bitmap.baseTexture.update();
            this._body = new Sprite(bitmap);
            this._body.x = (TILE - bitmap.width) / 2;
            this._body.y = -2;
            this._gauge = new Sprite(new Bitmap(TILE, 14));
            this._gauge.y = TILE - 13;
            this.addChild(this._base);
            this.addChild(this._body);
            this.addChild(this._gauge);
            this.place(unit.pos);
            this.refresh();
        }

        place(pos) {
            this.x = (pos % COLS) * TILE;
            this.y = Math.floor(pos / COLS) * TILE;
        }

        refresh() {
            const b = this._gauge.bitmap;
            const rate = this.unit.hp / UNITS[this.unit.type].hp;
            const color = rate > 0.6 ? "#5fdc5f" : rate > 0.3 ? "#ffd23f" : "#ff5a4a";
            b.clear();
            b.fillRect(3, 6, 42, 6, INK);
            b.fillRect(4, 7, Math.ceil(40 * rate), 4, color);
            b.fontSize = 13;
            b.outlineWidth = 4;
            b.outlineColor = "#000000";
            b.drawText(this.unit.hp, 0, 0, TILE - 2, 13, "right");
        }

        setDone(done) {
            this._body.setColorTone(done ? [-50, -50, -50, 200] : [0, 0, 0, 0]);
        }

        flash() {
            this._body.setBlendColor([255, 255, 255, 200]);
            this._flashCount = 10;
        }

        update() {
            super.update();
            if (this._flashCount > 0 && --this._flashCount === 0) {
                this._body.setBlendColor([0, 0, 0, 0]);
            }
        }
    }

    //=========================================================================
    // หน้าต่าง

    class Window_WarText extends Window_Base {
        // lines: [ข้อความ, สี, ขนาด]
        setLines(lines, lineHeight = 28) {
            const key = JSON.stringify(lines);
            if (key === this._key) return;
            this._key = key;
            this.contents.clear();
            let y = 0;
            for (const [text = "", color = 0, size = 18] of lines) {
                this.contents.fontSize = size;
                this.changeTextColor(ColorManager.textColor(color));
                this.drawText(text, 0, y + (lineHeight - this.lineHeight()) / 2, this.innerWidth);
                y += lineHeight;
            }
        }
    }

    class Window_WarMenu extends Window_Command {
        makeCommandList() {
            for (const [name, symbol, enabled = true] of this._items || []) {
                this.addCommand(name, symbol, enabled);
            }
        }

        setup(title, items, onSelect, cancelSymbol) {
            this._items = items;
            this._title = title;
            const w = 460;
            const h = this.fittingHeight(items.length + 1) + 8;
            this.move((Graphics.boxWidth - w) / 2, (Graphics.boxHeight - h) / 2, w, h);
            this.createContents();
            this._handlers = {};
            const finish = symbol => {
                this.hide();
                this.deactivate();
                onSelect(symbol);
            };
            for (const [, symbol] of items) this.setHandler(symbol, () => finish(symbol));
            if (cancelSymbol) this.setHandler("cancel", () => finish(cancelSymbol));
            this.refresh();
            this.select(0);
            this.show();
            this.activate();
        }

        itemRect(index) {
            const rect = super.itemRect(index);
            rect.y += this.itemHeight();
            return rect;
        }

        drawAllItems() {
            this.changeTextColor(ColorManager.systemColor());
            this.drawText(this._title || "", 0, 4, this.innerWidth, "center");
            this.resetTextColor();
            super.drawAllItems();
        }

        itemTextAlign() {
            return "center";
        }
    }

    const roundBox = (bitmap, x, y, w, h, radius, fill, border, lineWidth = 2) => {
        const c = bitmap.context;
        c.save();
        c.beginPath();
        c.moveTo(x + radius, y);
        c.arcTo(x + w, y, x + w, y + h, radius);
        c.arcTo(x + w, y + h, x, y + h, radius);
        c.arcTo(x, y + h, x, y, radius);
        c.arcTo(x, y, x + w, y, radius);
        c.closePath();
        c.fillStyle = fill;
        c.fill();
        if (border) {
            c.strokeStyle = border;
            c.lineWidth = lineWidth;
            c.stroke();
        }
        c.restore();
        bitmap.baseTexture.update();
    };

    // พื้นการ์ดไล่สีจากสีหมวดลงไปหาสีเข้ม
    const cardFill = (bitmap, y, h, color) => {
        const gradient = bitmap.context.createLinearGradient(0, y, 0, y + h);
        gradient.addColorStop(0, color);
        gradient.addColorStop(0.75, "#171b28");
        return gradient;
    };

    const drawCoin = (bitmap, x, y, radius) => {
        bitmap.drawCircle(x, y, radius, "#8a5a10");
        bitmap.drawCircle(x, y, radius - 1.5, "#ffd34d");
        bitmap.drawCircle(x - radius * 0.2, y - radius * 0.2, radius * 0.4, "#fff3b8");
    };

    const branchOf = type => BRANCHES.find(branch => branch.types.includes(type));
    const PORTRAIT = 92;

    // วาดข้อความสั้นๆ ในหน้าต่าง โดยไม่เปลี่ยนการตั้งค่าอื่น
    const label = (w, text, x, y, width, { size = 16, color = 0, align = "left" } = {}) => {
        w.contents.fontSize = size;
        w.changeTextColor(typeof color === "string" ? color : ColorManager.textColor(color));
        w.drawText(text, x, y - (w.lineHeight() - size) / 2, width, align);
    };

    // ปุ่มกดบนจอ
    class Sprite_WarButton extends Sprite {
        constructor(text, w, h, fill, border, onClick) {
            super(new Bitmap(w, h));
            this._onClick = onClick;
            roundBox(this.bitmap, 1, 1, w - 2, h - 2, 9, fill, border);
            this.bitmap.fontSize = 18;
            this.bitmap.outlineWidth = 4;
            this.bitmap.drawText(text, 4, 0, w - 8, h, "center");
        }

        // คืน true ถ้าเพิ่งถูกกดในเฟรมนี้
        tryClick() {
            const x = TouchInput.x - this.x;
            const y = TouchInput.y - this.y;
            if (!this.visible || !TouchInput.isClicked()) return false;
            if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
            this._onClick();
            return true;
        }
    }

    // ปุ่มเปิดปิดเพลง ใช้ค่าเดียวกับระดับเสียง BGM ในหน้าตั้งค่า
    class Sprite_WarMusic extends Sprite {
        constructor(x, y) {
            super(new Bitmap(48, 48));
            this.move(x, y);
        }

        update() {
            super.update();
            const on = ConfigManager.bgmVolume > 0;
            if (on !== this._on) this.redraw(on);
            const x = TouchInput.x - this.x;
            const y = TouchInput.y - this.y;
            const clicked = TouchInput.isClicked() && x >= 0 && y >= 0 && x < this.width && y < this.height;
            if (clicked || Input.isTriggered("warMusic")) this.toggle();
        }

        toggle() {
            if (ConfigManager.bgmVolume > 0) {
                ConfigManager.warMusicVolume = ConfigManager.bgmVolume;
                ConfigManager.bgmVolume = 0;
            } else {
                ConfigManager.bgmVolume = ConfigManager.warMusicVolume;
            }
            ConfigManager.save();
            SoundManager.playCursor();
        }

        redraw(on) {
            this._on = on;
            const b = this.bitmap;
            b.clear();
            roundBox(b, 1, 1, 46, 46, 9, on ? "#2c4f86" : "#3a3d48", on ? "#8fb9ff" : "#8b8f9c");
            const p = pen(b.context);
            const c = b.context;
            c.save();
            c.strokeStyle = c.fillStyle = on ? "#ffffff" : "#a9adb8";
            c.lineWidth = 3;
            c.beginPath();
            c.moveTo(19, 33);
            c.lineTo(19, 14);
            c.lineTo(34, 11);
            c.lineTo(34, 30);
            c.stroke();
            for (const [x, y] of [[15, 33], [30, 30]]) {
                c.beginPath();
                c.ellipse(x, y, 5, 4, 0, 0, Math.PI * 2);
                c.fill();
            }
            c.restore();
            if (!on) p.line("#ff5a4d", 4, [9, 39], [39, 9]);
            b.baseTexture.update();
        }
    }

    Input.keyMapper[77] = "warMusic"; // ปุ่ม M
    Input.keyMapper[66] = "warBuy"; // ปุ่ม B

    // หน้าจอทั้งหมดของเกมนี้ มีปุ่มเพลงอยู่ข้างปุ่มย้อนกลับ
    class Scene_War extends Scene_MenuBase {
        start() {
            super.start();
            this.addChild(new Sprite_WarMusic(Graphics.width - 160, this.buttonY()));
        }
    }

    // การ์ดหน่วยแยกแท็บตามเหล่า ทับสนามไว้ระหว่างเลือกซื้อ
    // ลำดับรายการ: แท็บ, หน่วยของแท็บที่เปิดอยู่, ดูสนามรบ, ปุ่มจบ
    class Window_WarShop extends Window_Command {
        setEngine(engine, side, lastLabel) {
            this._engine = engine;
            this._side = side;
            this._lastLabel = lastLabel;
            this.refresh();
            this.select(BRANCHES.length);
        }

        branch() {
            return BRANCHES[this._branch || 0];
        }

        // หน่วยที่ชี้อยู่ หรือ null ถ้าชี้แท็บหรือปุ่ม
        currentType() {
            return this.currentSymbol() === "unit" ? this.currentExt() : null;
        }

        makeCommandList() {
            if (!this._engine) return;
            BRANCHES.forEach((branch, i) => this.addCommand(branch.name, "tab", true, i));
            for (const type of this.branch().types) {
                this.addCommand(UNITS[type].name, "unit", this._engine.canDeploy(type, this._side), type);
            }
            this.addCommand("ดูสนามรบ", "view");
            this.addCommand(this._lastLabel, "done");
        }

        openBranch(index) {
            if (index === (this._branch || 0)) return;
            this._branch = index;
            this.refresh();
        }

        update() {
            super.update();
            if (this.active && this.currentSymbol() === "tab") this.openBranch(this.currentExt());
        }

        // แผงรายละเอียดเปิดปิดตามหน้าต่างนี้
        show() {
            super.show();
            if (this.detail) this.detail.show();
        }

        hide() {
            super.hide();
            if (this.detail) this.detail.hide();
        }

        portrait(type) {
            const key = type + this._side;
            this._portraits = this._portraits || {};
            return this._portraits[key] || (this._portraits[key] = makeUnitBitmap(type, this._side, PORTRAIT));
        }

        maxCols() {
            return SHOP_COLS;
        }

        // ทุกการ์ดอยู่ในหน้าเดียว ไม่ต้องเลื่อน
        overallHeight() {
            return this.innerHeight;
        }

        maxVisibleItems() {
            return this.maxItems();
        }

        itemRect(index) {
            const first = BRANCHES.length;
            const end = first + this.branch().types.length;
            if (index < first) {
                const w = this.innerWidth / first;
                return new Rectangle(Math.floor(index * w) + 2, 0, Math.floor(w) - 4, 42);
            }
            if (index >= end) {
                const left = this.innerWidth - (index === end ? 284 : 140);
                return new Rectangle(left, this.innerHeight - 46, 138, 44);
            }
            const w = this.innerWidth / SHOP_COLS;
            const h = (this.innerHeight - 52 - 50) / 2;
            const i = index - first;
            return new Rectangle(Math.floor((i % SHOP_COLS) * w) + 3, 50 + Math.floor(i / SHOP_COLS) * h,
                Math.floor(w) - 6, Math.floor(h) - 6);
        }

        cursorDown() {
            const first = BRANCHES.length;
            const last = this.maxItems() - 1;
            const end = last - 2; // หน่วยตัวสุดท้าย
            const i = this.index();
            if (i < first) this.smoothSelect(first);
            else if (i > end) this.smoothSelect(this._branch || 0);
            else if (i + SHOP_COLS <= end) this.smoothSelect(i + SHOP_COLS);
            else if (i < first + SHOP_COLS && end >= first + SHOP_COLS) this.smoothSelect(end);
            else this.smoothSelect(last);
        }

        cursorUp() {
            const first = BRANCHES.length;
            const last = this.maxItems() - 1;
            const i = this.index();
            if (i < first) this.smoothSelect(last);
            else if (i > last - 2) this.smoothSelect(last - 2);
            else this.smoothSelect(i - SHOP_COLS >= first ? i - SHOP_COLS : this._branch || 0);
        }

        cursorPagedown() {
            this.turnBranch(1);
        }

        cursorPageup() {
            this.turnBranch(-1);
        }

        turnBranch(step) {
            this.openBranch(((this._branch || 0) + step + BRANCHES.length) % BRANCHES.length);
            this.select(BRANCHES.length);
        }

        ownedCount(type) {
            return this._engine.units.filter(u => u.side === this._side && u.type === type).length;
        }

        drawAllItems() {
            if (!this._engine) return;
            this.drawArmy();
            super.drawAllItems();
        }

        // กองทัพที่ซื้อแล้ว แถบล่าง
        drawArmy() {
            const y = this.innerHeight - 46;
            const total = this._engine.units.filter(u => u.side === this._side).length;
            const width = this.innerWidth - 292;
            roundBox(this.contentsBack, 2, y, width, 44, 8, "rgba(0, 0, 0, 0.45)", "rgba(255, 255, 255, 0.18)", 1);
            label(this, "กองทัพ", 12, y + 5, 60, { size: 14, color: 8 });
            label(this, `${total}/${MAX_UNITS}`, 12, y + 22, 60, { size: 17, color: total < MAX_UNITS ? 0 : 2 });
            // หนึ่งขีดต่อหนึ่งตัว จำนวนแต่ละชนิดดูได้ที่มุมการ์ด
            const step = (width - 82) / MAX_UNITS;
            for (let i = 0; i < MAX_UNITS; i++) {
                this.contents.fillRect(Math.round(72 + i * step), y + 14, Math.floor(step) - 2, 18,
                    i < total ? SIDE_COLORS[this._side].main : "rgba(255, 255, 255, 0.14)");
            }
        }

        drawItemBackground(index) {
            const { x, y, width, height } = this.itemRect(index);
            const symbol = this.commandSymbol(index);
            const b = this.contentsBack;
            if (symbol === "tab") {
                const open = index === (this._branch || 0);
                const { color } = BRANCHES[index];
                roundBox(b, x + 1, y + 1, width - 2, height - 2, 9, open ? color : "#1b1d26", open ? "#ffffff" : color);
            } else if (symbol === "unit") {
                const enabled = this.isCommandEnabled(index);
                const { color } = this.branch();
                roundBox(b, x + 1, y + 1, width - 2, height - 2, 9,
                    enabled ? cardFill(b, y, height, color) : "#1b1d26", enabled ? color : "#3b3e4a");
            } else {
                const view = symbol === "view";
                roundBox(b, x + 1, y + 1, width - 2, height - 2, 10,
                    view ? "#2c4f86" : "#2f7d3b", view ? "#8fb9ff" : "#9be28d");
            }
        }

        drawItem(index) {
            const { x, y, width, height } = this.itemRect(index);
            const symbol = this.commandSymbol(index);
            if (symbol === "unit") {
                this.drawCard(index);
                return;
            }
            const count = symbol === "tab"
                ? BRANCHES[index].types.reduce((sum, type) => sum + this.ownedCount(type), 0) : 0;
            label(this, this.commandName(index), x, y + (height - 20) / 2, width - (count ? 32 : 0),
                { size: 19, align: "center" });
            if (count) this.drawBadge(count, x + width - 34, y + 11);
        }

        drawBadge(count, x, y) {
            roundBox(this.contents, x, y, 26, 19, 7, SIDE_COLORS[this._side].main, "#ffffff", 1);
            label(this, "x" + count, x, y + 2, 26, { size: 14, align: "center" });
        }

        drawCard(index) {
            const { x, y, width } = this.itemRect(index);
            const type = this._list[index].ext;
            const u = UNITS[type];
            this.changePaintOpacity(this.isCommandEnabled(index));
            this.contents.blt(this.portrait(type), 0, 0, PORTRAIT, PORTRAIT, x + (width - PORTRAIT) / 2, y + 2);
            label(this, u.name, x + 4, y + 98, width - 8, { size: 15, align: "center" });
            const poor = this._engine.money[this._side] < u.cost;
            const textWidth = String(u.cost).length * 9;
            const left = x + (width - textWidth - 16) / 2;
            drawCoin(this.contents, left + 5, y + 128, 6);
            label(this, u.cost, left + 15, y + 120, textWidth + 8, { size: 16, color: poor ? 2 : 6 });
            this.contents.fillRect(x + 10, y + 144, width - 20, 1, "rgba(255, 255, 255, 0.25)");
            const range = !u.dice ? "-" : u.min ? `${u.min}-${u.range}` : u.range;
            const stats = [["พลัง", u.hp], ["เดิน", u.mv], ["ยิง", range], ["เต๋า", u.dice || "-"]];
            stats.forEach(([name, value], i) => {
                const sx = x + 8 + (i % 2) * (width - 12) / 2;
                const sy = y + 150 + Math.floor(i / 2) * 21;
                label(this, name, sx, sy, 28, { size: 13, color: 8 });
                label(this, value, sx + 26, sy, width / 2 - 36, { size: 14 });
            });
            this.changePaintOpacity(true);
            const owned = this.ownedCount(type);
            if (owned) this.drawBadge(owned, x + width - 32, y + 6);
        }
    }

    // แผงรายละเอียดของหน่วยที่ชี้อยู่
    class Window_WarUnit extends Window_Base {
        isTouchedInside() {
            const p = this.worldTransform.applyInverse(new Point(TouchInput.x, TouchInput.y));
            return p.x >= 0 && p.y >= 0 && p.x < this.width && p.y < this.height;
        }

        isFooterTouched() {
            const p = this.worldTransform.applyInverse(new Point(TouchInput.x, TouchInput.y));
            return this.isTouchedInside() && p.y >= this.height - this.padding - 40;
        }

        // type ว่าง = สรุปกองทัพ, placing = กำลังเลือกช่องวาง
        setUnit(type, shop, placing, lifted) {
            const engine = shop._engine;
            const side = shop._side;
            const key = [type, side, placing, lifted, engine.money[side], engine.units.length].join();
            if (key === this._key) return;
            this._key = key;
            this._lifted = lifted;
            this.contents.clear();
            this.contentsBack.clear();
            if (type) this.drawUnit(type, shop, placing);
            else this.drawSummary(shop);
        }

        drawUnit(type, shop, placing) {
            const u = UNITS[type];
            const w = this.innerWidth;
            const { color, name } = branchOf(type);
            const back = this.contentsBack;
            roundBox(back, 1, 1, w - 2, 108, 10, cardFill(back, 0, 108, color), color);
            this.contents.blt(shop.portrait(type), 0, 0, PORTRAIT, PORTRAIT, (w - 92) / 2, 8, 92, 92);
            label(this, name, 8, 7, w - 16, { size: 12, color: "rgba(255, 255, 255, 0.75)" });
            label(this, u.name, 0, 118, w - 62, { size: 20, color: 6 });
            drawCoin(this.contents, w - 48, 128, 7);
            label(this, u.cost, w - 38, 119, 38, { size: 18, color: 6 });

            const bars = [
                ["พลังชีวิต", u.hp, 26, "#5fdc5f"], ["เดิน", u.mv, 7, "#5ab4ff"],
                ["ระยะยิง", u.dice ? u.range : 0, 5, "#ffb347"], ["ลูกเต๋า", u.dice, 3, "#ff6b5a"],
                ["มองเห็น", u.sight, 6, "#c79bff"]
            ];
            bars.forEach(([text, value, max, fill], i) => {
                const y = 148 + i * 22;
                const full = w - 92;
                label(this, text, 0, y, 62, { size: 14 });
                roundBox(this.contents, 64, y + 3, full, 10, 5, "rgba(0, 0, 0, 0.6)");
                if (value) roundBox(this.contents, 64, y + 3, Math.max(10, full * value / max), 10, 5, fill);
                label(this, value || "-", w - 24, y, 24, { size: 15, align: "right" });
            });

            let y = 266;
            label(this, "ความสามารถ", 0, y, w, { size: 16, color: 16 });
            y += 22;
            for (const text of SKILLS[type]) {
                this.contents.drawCircle(5, y + 8, 3, color);
                label(this, text, 14, y, w - 14, { size: 14 });
                y += 20;
            }
            y += 6;
            const classes = good => Object.keys(u.vs).filter(c => (good ? u.vs[c] > 0 : u.vs[c] < 0))
                .map(c => CLASS_NAMES[c]).join(" ");
            const never = (u.cannot || []).map(c => CLASS_NAMES[c]).join(" ");
            const rows = [["เก่งสู้", classes(true), 3], ["อ่อนต่อ", classes(false), 2], ["ยิงไม่ได้", never, 2],
                ["ห้ามเข้า", barriersOf(type), 17]];
            for (const [text, list, tone] of rows) {
                if (!list) continue;
                label(this, text, 0, y, 54, { size: 14, color: tone });
                label(this, list, 56, y, w - 56, { size: 14 });
                y += 20;
            }
            this.drawFooter(type, shop, placing);
        }

        drawFooter(type, shop, placing) {
            const w = this.innerWidth;
            const y = this.innerHeight - 40;
            const blocked = this.blockedReason(type, shop);
            if (placing) {
                const sell = this._lifted;
                roundBox(this.contentsBack, 1, y, w - 2, 38, 9, sell ? "#7a5a16" : "#2c4f86", sell ? "#ffd34d" : "#8fb9ff");
                label(this, sell ? `คืนหน่วยนี้ +${UNITS[type].cost} เงิน` : "◀ เลือกหน่วยอื่น", 0, y + 11, w, { size: 17, align: "center" });
            } else {
                roundBox(this.contentsBack, 1, y, w - 2, 38, 9, blocked ? "#4a2424" : "#2f7d3b",
                    blocked ? "#c26a5e" : "#9be28d");
                label(this, blocked || "วางหน่วยนี้", 4, y + 11, w - 8, { size: 16, align: "center" });
            }
        }

        blockedReason(type, { _engine: engine, _side: side }) {
            if (engine.money[side] < UNITS[type].cost) return "เงินไม่พอ";
            if (engine.units.filter(u => u.side === side).length >= MAX_UNITS) return "กองทัพเต็มแล้ว";
            return engine.canDeploy(type, side) ? "" : "ไม่มีช่องให้วาง";
        }

        drawSummary(shop) {
            const w = this.innerWidth;
            const engine = shop._engine;
            label(this, "กองทัพของคุณ", 0, 4, w, { size: 20, color: 6, align: "center" });
            const types = SHOP.filter(type => shop.ownedCount(type));
            if (!types.length) label(this, "ยังไม่มีทหาร เลือกการ์ดก่อน", 0, 44, w, { size: 15, color: 8, align: "center" });
            types.forEach((type, i) => {
                const y = 38 + i * Math.min(31, (this.innerHeight - 80) / types.length);
                this.contents.blt(shop.portrait(type), 0, 0, PORTRAIT, PORTRAIT, 2, y, 28, 28);
                label(this, UNITS[type].name, 38, y + 6, w - 70, { size: 15 });
                label(this, "x" + shop.ownedCount(type), w - 34, y + 6, 34, { size: 16, color: 6, align: "right" });
            });
            label(this, "เงินคงเหลือ", 0, this.innerHeight - 28, w, { size: 16, color: 8 });
            label(this, engine.money[shop._side], 0, this.innerHeight - 28, w, { size: 18, color: 6, align: "right" });
        }
    }

    //=========================================================================
    // Scene_WarStage: เลือกสมรภูมิ

    class Window_WarStages extends Window_Command {
        makeCommandList() {
            STAGES.forEach((stage, i) => {
                this.addCommand(stage.name, "ok", true, i);
            });
        }

        // ดาวแสดงเฉพาะตอนเล่นกับ AI
        showStars(shown) {
            if (this._stars === shown) return;
            this._stars = shown;
            this.refresh();
        }

        drawItem(index) {
            const rect = this.itemLineRect(index);
            this.resetTextColor();
            this.drawText(this.commandName(index), rect.x, rect.y, rect.width - 66);
            if (!this._stars) return;
            const count = ConfigManager.warStars[index] || 0;
            this.contents.fontSize = 20;
            for (let i = 0; i < 3; i++) {
                this.changeTextColor(i < count ? "#ffd84a" : "#5d6270");
                this.drawText("★", rect.x + rect.width - 62 + i * 21, rect.y, 21, "center");
            }
            this.resetFontSettings();
        }
    }

    // แถบตัวเลือกใต้รายการสมรภูมิ (ระดับความยาก หรือจำนวนผู้เล่น) กดที่ปุ่มหรือกดซ้าย/ขวา
    class Window_WarPick extends Window_Base {
        setup(title, items, value) {
            this._title = title;
            this._items = items;
            this._value = value;
            this.refresh();
        }

        buttonRect(i) {
            const gap = 6;
            const w = (this.innerWidth - gap * (this._items.length - 1)) / this._items.length;
            return new Rectangle(Math.round(i * (w + gap)), 32, Math.floor(w), 44);
        }

        select(value) {
            if (value === this._value) return;
            this._value = value;
            this.refresh();
        }

        refresh() {
            this.contents.clear();
            this.contents.fontSize = 18;
            this.changeTextColor(ColorManager.systemColor());
            this.drawText(`◀  ${this._title}  ▶`, 0, -6, this.innerWidth, "center");
            this._items.forEach(({ name, value, color }, i) => {
                const { x, y, width, height } = this.buttonRect(i);
                const on = value === this._value;
                roundBox(this.contents, x + 1, y + 1, width - 2, height - 2, 9, on ? color : "#20242e", on ? "#ffffff" : color);
                this.changeTextColor(on ? "#ffffff" : "#b9bfcc");
                this.drawText(name, x + 2, y + 4, width - 4, "center");
            });
            this.resetFontSettings();
        }

        // คืนตัวเลือกที่เพิ่งถูกคลิก หรือ undefined
        clickedValue() {
            if (!TouchInput.isClicked()) return undefined;
            const x = TouchInput.x - this.parent.x - this.x - this.padding;
            const y = TouchInput.y - this.parent.y - this.y - this.padding;
            const i = this._items.findIndex((item, n) => this.buttonRect(n).contains(x, y));
            return i < 0 ? undefined : this._items[i].value;
        }

        // คืนตัวเลือกข้างๆ เมื่อกดซ้าย/ขวา หรือ undefined
        steppedValue() {
            const step = Input.isRepeated("right") ? 1 : Input.isRepeated("left") ? -1 : 0;
            const i = this._items.findIndex(item => item.value === this._value) + step;
            return step && this._items[i] ? this._items[i].value : undefined;
        }
    }

    class Scene_WarStage extends Scene_War {
        create() {
            super.create();
            requestFields();
            const top = this.buttonAreaBottom();
            const h = Graphics.boxHeight - top;
            const w = 300;
            const pickHeight = 104;
            this._title = new Window_WarText(new Rectangle(0, 0, Graphics.boxWidth - 166, top));
            this.addWindow(this._title);
            this._pick = new Window_WarPick(new Rectangle(0, top + h - pickHeight, w, pickHeight));
            this.addWindow(this._pick);
            this._list = new Window_WarStages(new Rectangle(0, top, w, h - pickHeight));
            this._list.setHandler("ok", () => {
                if (this._online) {
                    SceneManager.push(Scene_WarOnline);
                    return;
                }
                if (fieldOf(STAGES[this._list.index()], this._players).error) {
                    SoundManager.playBuzzer();
                    this._list.activate();
                    return;
                }
                SceneManager.push(Scene_WarBattle);
                SceneManager.prepareNextScene(this._list.index(), this._players, null, ConfigManager.warLevel);
            });
            this._list.setHandler("cancel", () => this.leave());
            this._list.select(Scene_WarStage.lastIndex || 0);
            this.addWindow(this._list);
            this._info = new Window_WarText(new Rectangle(w, top, Graphics.boxWidth - w, h));
            this.addWindow(this._info);
            this._preview = new Sprite();
            this._info.addChild(this._preview);
            this._menu = new Window_WarMenu(new Rectangle(0, 0, 460, 200));
            this._menu.backOpacity = 255;
            this._menu.hide();
            this._menu.deactivate();
            this.addWindow(this._menu);
            this.setMode(Scene_WarStage.mode || "ai");
            if (!Scene_WarStage.mode) this.askMode();
        }

        // ai = เล่นกับ AI เลือกระดับ  many = เล่นหลายคน เลือกจำนวนคน
        setMode(mode) {
            this._mode = mode;
            this._online = false;
            if (mode === "ai") {
                this._players = 1;
                const items = LEVELS.map(({ name, fill }, value) => ({ name, value, color: fill }));
                this._pick.setup("ระดับความยาก", items, ConfigManager.warLevel);
            } else {
                this._players = Scene_WarStage.lastPlayers || 2;
                this._pick.setup("จำนวนผู้เล่น", [
                    { name: "2 คน", value: 2, color: "#2c5fa8" },
                    { name: "3 คน", value: 3, color: "#2c5fa8" },
                    { name: "ออนไลน์", value: "online", color: "#7a4fa8" }
                ], this._players);
            }
        }

        // โหลดแผนที่ก่อน แล้วจึงโหลดภาพไทล์เซ็ตที่แผนที่เหล่านั้นใช้
        isReady() {
            if (!fieldsReady()) return false;
            if (!this._tiles) {
                this._tiles = {};
                for (const id of stageMapIds) {
                    const { tilesetId } = window[fieldName(id)];
                    this._tiles[tilesetId] = this._tiles[tilesetId] || loadTiles(tilesetId);
                }
            }
            return super.isReady();
        }

        // ใช้เมื่อเปิดจากคำสั่งปลั๊กอิน ซึ่งไม่ได้เลือกแบบมาจากหน้าแรก
        askMode() {
            this._list.deactivate();
            this._menu.setup("เลือกแบบการเล่น", [["เล่นกับ AI", "ai"], ["เล่นหลายคน", "many"]], mode => {
                if (mode === "back") {
                    this.leave();
                    return;
                }
                Scene_WarStage.mode = mode;
                this.setMode(mode);
                this._list.activate();
            }, "back");
        }

        updatePick() {
            if (!this._list.active || SceneManager.isSceneChanging()) return;
            const clicked = this._pick.clickedValue();
            const value = clicked === undefined ? this._pick.steppedValue() : clicked;
            if (value === undefined) return;
            SoundManager.playCursor();
            this._pick.select(value);
            if (this._mode === "ai") {
                if (ConfigManager.warLevel === value) return;
                ConfigManager.warLevel = value;
                ConfigManager.save();
                return;
            }
            this._online = value === "online";
            if (!this._online) Scene_WarStage.lastPlayers = this._players = value;
            // กดปุ่มออนไลน์แล้วเข้าได้เลย ส่วนคีย์บอร์ดต้องกดตกลงก่อน
            else if (clicked !== undefined) SceneManager.push(Scene_WarOnline);
        }

        leave() {
            AudioManager.replayBgm(this._bgm);
            this.popScene();
        }

        // เปิดหน้านี้ใหม่จากข้างนอก
        static open(mode = null) {
            Scene_WarStage.mode = mode;
            SceneManager.push(Scene_WarStage);
        }

        start() {
            super.start();
            this._bgm = Scene_WarStage.outerBgm || (Scene_WarStage.outerBgm = AudioManager.saveBgm());
            AudioManager.playBgm({ name: "Theme5", volume: 70, pitch: 100, pan: 0 });
        }

        popScene() {
            Scene_WarStage.outerBgm = null;
            super.popScene();
        }

        update() {
            super.update();
            this.updatePick();
            const index = this._list.index();
            const ai = this._mode === "ai";
            const players = this._players;
            const level = ConfigManager.warLevel;
            const key = [index, this._mode, players, level, this._online].join("/");
            if (index < 0 || key === this._shown) return;
            this._shown = key;
            Scene_WarStage.lastIndex = index;
            this._list.showStars(ai);
            const rank = LEVELS[level];
            this._title.setLines([ai
                ? [`เล่นกับ AI  ระดับ${rank.name}  เลือกสมรภูมิ`, rank.color, 20]
                : [this._online ? "เล่นออนไลน์  กดตกลงเพื่อสร้างหรือเข้าห้อง" : `เล่น ${players} คน ผลัดกันเล่น  เลือกสมรภูมิ`, 6, 20]]);
            const stage = stageAt(index, level);
            const field = fieldOf(stage, players);
            this._preview.visible = !field.error;
            if (field.error) {
                const id = stage.maps[sideCount(players)];
                this._info.setLines([
                    [stage.name, 6], ["แผนที่นี้ยังเล่นไม่ได้", 18], [field.error],
                    [`แก้ที่แผนที่หมายเลข ${id} ใน RPG Maker`, 8]
                ]);
                return;
            }
            const { cols, rows } = field;
            const width = this._info.innerWidth;
            const scale = Math.min(width / (cols * TILE), 400 / (rows * TILE));
            if (this._preview.bitmap) this._preview.bitmap.destroy();
            this._preview.bitmap = new Bitmap(cols * TILE, rows * TILE);
            this._preview.scale.set(scale);
            this._preview.x = this._info.padding + (width - cols * TILE * scale) / 2;
            this._preview.y = this._info.padding + (400 - rows * TILE * scale) / 2;
            drawField(this._preview.bitmap, field.data, this._tiles[field.tilesetId], cols, rows);
            const money = players === 1
                ? `เงินของคุณ ${stage.budget}   เงินศัตรู ${stage.enemy}`
                : `${players} คน   เงินคนละ ${stage.budget}`;
            const blank = Array.from({ length: ai ? 14 : 15 }, () => [""]);
            this._info.setLines([
                ...blank,
                [`${stage.name}  ${cols} x ${rows}   ${money}`, 6],
                [stage.note[0]],
                [stage.note[1]],
                ...(ai ? [[`ระดับ${rank.name}: ${rank.note}`, rank.color]] : [])
            ]);
        }
    }

    //=========================================================================
    // WarNet: เล่นออนไลน์แบบสร้างห้อง
    // ผู้เล่นต่อกันโดยตรงด้วย WebRTC เซิร์ฟเวอร์จับคู่ใช้แค่ตอนเข้าห้อง
    // เครื่องที่สร้างห้อง (ฝ่าย 0) ตรวจและเรียงลำดับคำสั่งทั้งหมด
    // แล้วส่งให้ทุกเครื่องเล่นตามด้วยเลขสุ่มชุดเดียวกัน ผลจึงตรงกันเสมอ

    const NET_VERSION = 5;
    const ROOM_PREFIX = "occupation-war-";
    const ROOM_DIGITS = 6;
    const JOIN_TIMEOUT = 25000;
    const SILENCE_TIMEOUT = 25000;
    const ICE_SERVERS = [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun.cloudflare.com:3478" }
    ];
    if (params.turnServer) {
        ICE_SERVERS.push({
            urls: params.turnServer,
            username: params.turnUser || "",
            credential: params.turnPassword || ""
        });
    }

    const hashText = text => {
        let h = 0x811c9dc5;
        for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
        return h >>> 0;
    };

    // ใช้ตรวจว่าทุกเครื่องมีกติกาและแผนที่ชุดเดียวกัน
    const gameFingerprint = () => hashText(JSON.stringify([
        NET_VERSION, ORDERS, FOG, BOMB, SPY, MAX_UNITS, UNITS, STAGES, TERRAIN, MOVE, STORM,
        STAGES.map(stage => [2, 3].map(players => {
            const field = fieldOf(stage, players);
            return field.error || [field.cols, field.rows, field.terrain, field.zones, field.homes];
        }))
    ]));

    // เลขสุ่มที่ทุกเครื่องได้เหมือนกันเมื่อใช้ seed เดียวกัน (mulberry32)
    const seededRandom = seed => () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const randomDigits = n => Array.from({ length: n }, () => rand(10)).join("");

    class WarNet {
        // role: "host" หรือ "guest"
        constructor(role, { players = 0, stage = 0, code = "" }) {
            this.role = role;
            this.players = players;
            this.stage = stage;
            this.code = role === "host" ? randomDigits(ROOM_DIGITS) : code;
            this.side = role === "host" ? 0 : -1;
            this.joined = role === "host" ? 1 : 0;
            this.links = new Map();
            this.inbox = [];
            this.error = null;
            this.closed = false;
            this.started = false;
            this.gameNo = 0;
            this.seed = 0;
            this.fingerprint = gameFingerprint();
            this._token = Math.random().toString(36).slice(2);
            this._id = role === "host" ? ROOM_PREFIX + this.code
                : `${ROOM_PREFIX}guest-${this._token}${randomDigits(6)}`;
            this._startTime = Date.now();
            this._retries = 0;
            this._ticks = 0;
            WarNet.current = this;
            this._timer = setInterval(() => this.tick(), 1000);
            this._onUnload = () => this.close();
            window.addEventListener("pagehide", this._onUnload);
            this.openSignal();
        }

        isHost() {
            return this.role === "host";
        }

        isFull() {
            return this.joined === this.players;
        }

        fail(message) {
            if (!this.error && !this.closed) this.error = message;
        }

        //------------------------------------------------------- เซิร์ฟเวอร์จับคู่

        openSignal() {
            const query = `key=peerjs&id=${this._id}&token=${this._token}&version=1.5.4`;
            const ws = new WebSocket(`${SIGNAL_SERVER}?${query}`);
            this._ws = ws;
            ws.onmessage = e => {
                if (this._ws === ws) this.onSignal(JSON.parse(e.data));
            };
            ws.onclose = () => {
                if (this._ws === ws) this.onSignalClosed();
            };
        }

        onSignalClosed() {
            this._ws = null;
            this.online = false;
            if (this.closed || this.started || (!this.isHost() && this.links.size > 0)) return;
            if (++this._retries > 5) {
                this.fail("ต่อเซิร์ฟเวอร์จับคู่ห้องไม่ได้");
            } else {
                setTimeout(() => {
                    if (!this.closed && !this.started && !this._ws) this.openSignal();
                }, 1500);
            }
        }

        closeSignal() {
            const ws = this._ws;
            this._ws = null;
            if (ws) ws.close();
        }

        signal(type, dst, payload) {
            if (this._ws && this._ws.readyState === WebSocket.OPEN) {
                this._ws.send(JSON.stringify({ type, dst, payload }));
            }
        }

        onSignal({ type, src, payload }) {
            if (type === "OPEN") {
                this.online = true;
                this._retries = 0;
                if (!this.isHost() && this.links.size === 0) this.callHost();
            } else if (type === "ID-TAKEN") {
                if (this.isHost() && this.joined === 1) {
                    this.code = randomDigits(ROOM_DIGITS);
                    this._id = ROOM_PREFIX + this.code;
                }
            } else if (type === "ERROR") {
                this.fail("เซิร์ฟเวอร์จับคู่ห้องขัดข้อง");
            } else if (type === "EXPIRE") {
                if (!this.isHost() && this.side < 0) this.fail("ไม่พบห้องนี้ ตรวจรหัสอีกครั้ง");
            } else if (type === "OFFER" && this.isHost()) {
                this.answer(src, payload).catch(() => this.dropLink(this.links.get(src)));
            } else if (type === "ANSWER" || type === "CANDIDATE") {
                const link = this.links.get(src);
                if (link) this.accept(link, type, payload).catch(e => console.warn("WarNet", e));
            }
        }

        //------------------------------------------------------- ต่อกันโดยตรง

        // เซิร์ฟเวอร์ PeerJS รับเฉพาะข้อความที่มีข้อมูลครบตามรูปแบบของ PeerJS
        negotiate(type, link, payload) {
            this.signal(type, link.id, { ...payload, type: "data", connectionId: link.connectionId });
        }

        createLink(id, connectionId) {
            const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
            const link = { id, connectionId, pc, dc: null, side: -1, seen: Date.now(), waiting: [] };
            this.links.set(id, link);
            pc.onicecandidate = e => {
                if (e.candidate) this.negotiate("CANDIDATE", link, { candidate: e.candidate.toJSON() });
            };
            pc.onconnectionstatechange = () => {
                if (pc.connectionState === "failed" || pc.connectionState === "closed") this.dropLink(link);
            };
            return link;
        }

        attach(link, dc) {
            link.dc = dc;
            dc.onopen = () => {
                link.seen = Date.now();
                if (!this.isHost()) this.send(link, { t: "hello", fingerprint: this.fingerprint });
            };
            dc.onclose = () => this.dropLink(link);
            dc.onmessage = e => {
                let msg = null;
                try {
                    msg = JSON.parse(e.data);
                } catch (error) {
                    return;
                }
                link.seen = Date.now();
                if (msg && typeof msg.t === "string") this.receive(link, msg);
            };
        }

        async callHost() {
            const link = this.createLink(ROOM_PREFIX + this.code, "dc_" + this._token);
            this.attach(link, link.pc.createDataChannel("war"));
            try {
                await link.pc.setLocalDescription(await link.pc.createOffer());
                this.negotiate("OFFER", link, {
                    sdp: link.pc.localDescription,
                    label: link.connectionId,
                    reliable: true,
                    serialization: "json"
                });
            } catch (e) {
                this.fail("เครื่องนี้ต่อออนไลน์ไม่ได้");
            }
        }

        async answer(src, payload) {
            if (this.links.has(src) || this.links.size > 6) return;
            const link = this.createLink(src, payload.connectionId);
            link.pc.ondatachannel = e => this.attach(link, e.channel);
            await this.accept(link, "OFFER", payload);
            await link.pc.setLocalDescription(await link.pc.createAnswer());
            this.negotiate("ANSWER", link, { sdp: link.pc.localDescription });
        }

        // candidate ที่มาถึงก่อน description ต้องพักไว้ก่อน
        async accept(link, type, payload) {
            if (type === "CANDIDATE") {
                if (link.pc.remoteDescription) await link.pc.addIceCandidate(payload.candidate);
                else link.waiting.push(payload.candidate);
                return;
            }
            await link.pc.setRemoteDescription(payload.sdp);
            for (const candidate of link.waiting.splice(0)) await link.pc.addIceCandidate(candidate);
        }

        dropLink(link) {
            if (!link || !this.links.has(link.id)) return;
            this.links.delete(link.id);
            link.pc.close();
            if (!this.isHost()) {
                this.fail(this.side < 0 ? "ต่อกับห้องไม่ได้" : "การเชื่อมต่อกับห้องหลุด");
            } else if (link.side > 0) {
                this.joined--;
                if (this.started) this.inbox.push({ t: "left", from: link.side });
                else this.broadcast({ t: "lobby", joined: this.joined });
            }
        }

        //------------------------------------------------------- ข้อความ

        send(link, msg) {
            if (link.dc && link.dc.readyState === "open") link.dc.send(JSON.stringify(msg));
        }

        // host: ส่งถึงทุกคนที่เข้าห้องแล้ว, guest: ส่งถึง host
        broadcast(msg) {
            for (const link of this.links.values()) {
                if (!this.isHost() || link.side > 0) this.send(link, msg);
            }
        }

        receive(link, msg) {
            if (this.isHost()) this.receiveAsHost(link, msg);
            else this.receiveAsGuest(msg);
        }

        receiveAsHost(link, msg) {
            if (msg.t === "hello" && link.side < 0) {
                const refuse = msg.fingerprint !== this.fingerprint ? "เวอร์ชันเกมหรือแผนที่ไม่ตรงกับคนสร้างห้อง"
                    : this.started || this.isFull() ? "ห้องเต็มแล้ว" : null;
                if (refuse) {
                    this.send(link, { t: "refuse", reason: refuse });
                    return;
                }
                const used = [...this.links.values()].map(l => l.side);
                link.side = [1, 2].find(side => !used.includes(side));
                this.joined++;
                this.send(link, { t: "welcome", side: link.side, players: this.players, stage: this.stage });
                this.broadcast({ t: "lobby", joined: this.joined });
            } else if (this.started && link.side > 0 && ["army", "order"].includes(msg.t)) {
                if (this.inbox.length < 50) this.inbox.push({ ...msg, from: link.side });
            }
        }

        receiveAsGuest(msg) {
            if (msg.t === "welcome") {
                if (!STAGES[msg.stage] || ![2, 3].includes(msg.players)) {
                    this.fail("ข้อมูลห้องไม่ถูกต้อง");
                    return;
                }
                this.side = msg.side;
                this.players = msg.players;
                this.stage = msg.stage;
            } else if (msg.t === "lobby") {
                this.joined = msg.joined;
            } else if (msg.t === "refuse") {
                this.fail(String(msg.reason).slice(0, 60));
            } else if (msg.t === "closed") {
                this.fail("คนสร้างห้องปิดห้องแล้ว");
            } else if (msg.t === "setup") {
                this.beginGame(msg.seed);
            } else if (["begin", "do", "left", "reject"].includes(msg.t)) {
                this.inbox.push(msg);
            }
        }

        // host เริ่มเกม (หรือเริ่มเกมใหม่กับห้องเดิม)
        startGame() {
            const seed = rand(0x7fffffff);
            this.broadcast({ t: "setup", seed });
            this.beginGame(seed);
        }

        beginGame(seed) {
            this.seed = seed;
            this.started = true;
            this.inbox = [];
            this.gameNo++;
            this.closeSignal();
        }

        tick() {
            const now = Date.now();
            if (this._ws && this._ws.readyState === WebSocket.OPEN && ++this._ticks % 5 === 0) {
                this._ws.send(JSON.stringify({ type: "HEARTBEAT" }));
            }
            for (const link of [...this.links.values()]) {
                if (this._pinged !== undefined && now - this._pinged > 10000) link.seen = now; // เครื่องเพิ่งตื่น
                this.send(link, { t: "ping" });
                if (now - link.seen > SILENCE_TIMEOUT) this.dropLink(link);
            }
            this._pinged = now;
            if (!this.isHost() && this.side < 0 && now - this._startTime > JOIN_TIMEOUT) {
                this.fail("ต่อกับห้องไม่ได้ อาจเป็นเพราะเครือข่ายของคุณ");
            }
            // แท็บที่ถูกซ่อนจะไม่วาดเฟรม จึงเดินเกมจากตัวจับเวลาแทน เพื่อไม่ให้คนอื่นค้าง
            if (document.hidden && this.started) {
                try {
                    for (let i = 0; i < 60; i++) SceneManager.updateMain();
                } catch (e) {
                    SceneManager.catchException(e);
                }
            }
        }

        close() {
            if (this.closed) return;
            this.closed = true;
            if (WarNet.current === this) WarNet.current = null;
            clearInterval(this._timer);
            window.removeEventListener("pagehide", this._onUnload);
            this.closeSignal();
            if (this.isHost()) this.broadcast({ t: "closed" });
            const links = [...this.links.values()];
            this.links.clear();
            setTimeout(() => links.forEach(link => link.pc.close()), 300);
        }
    }
    WarNet.current = null;

    // ระหว่างออนไลน์ เกมต้องเดินต่อแม้ผู้เล่นสลับไปหน้าต่างอื่น
    const _isGameActive = SceneManager.isGameActive;
    SceneManager.isGameActive = function() {
        return !!WarNet.current || _isGameActive.call(this);
    };

    //=========================================================================
    // Scene_WarOnline: สร้างห้องและเข้าห้อง

    class Window_WarKeypad extends Window_Command {
        makeCommandList() {
            for (const key of ["1", "2", "3", "4", "5", "6", "7", "8", "9", "ลบ", "0", "ตกลง"]) {
                this.addCommand(key, "key", true, key);
            }
        }

        maxCols() {
            return 3;
        }

        itemTextAlign() {
            return "center";
        }
    }

    class Scene_WarOnline extends Scene_War {
        prepare(code = "") {
            this._inviteCode = code;
        }

        create() {
            super.create();
            requestFields();
            const top = this.buttonAreaBottom();
            this._title = new Window_WarText(new Rectangle(0, 0, Graphics.boxWidth - 166, top));
            this._title.setLines([["เล่นออนไลน์", 6, 22]]);
            this.addWindow(this._title);
            this._text = new Window_WarText(
                new Rectangle(0, top, Graphics.boxWidth, Graphics.boxHeight - top));
            this.addWindow(this._text);
            this._keypad = new Window_WarKeypad(
                new Rectangle((Graphics.boxWidth - 360) / 2, 300, 360, this.calcWindowHeight(4, true)));
            this._keypad.setHandler("key", () => this.pressKey(this._keypad.currentExt()));
            this._keypad.setHandler("cancel", () => this.openRoot());
            this._keypad.hide();
            this._keypad.deactivate();
            this.addWindow(this._keypad);
            this._menu = new Window_WarMenu(new Rectangle(0, 0, 460, 200));
            this._menu.backOpacity = 255;
            this._menu.hide();
            this._menu.deactivate();
            this.addWindow(this._menu);
            this._mode = "root";
            this._digits = "";
            this._onKeyDown = e => {
                if (!this._keypad.active) return;
                if (/^Digit\d$/.test(e.code)) this.pressKey(e.code.slice(5));
                else if (e.code === "Backspace") this.pressKey("ลบ");
            };
            document.addEventListener("keydown", this._onKeyDown);
        }

        isReady() {
            return fieldsReady() && super.isReady();
        }

        start() {
            super.start();
            if (this._inviteCode) this.join(this._inviteCode);
            else this.openRoot();
        }

        terminate() {
            super.terminate();
            document.removeEventListener("keydown", this._onKeyDown);
        }

        openRoot() {
            this._mode = "root";
            this._keypad.hide();
            this._keypad.deactivate();
            const items = [["สร้างห้อง", "create"], ["เข้าห้องด้วยรหัส", "join"], ["กลับ", "back"]];
            this._menu.setup("เล่นกับเพื่อนคนละเครื่อง", items, symbol => {
                if (symbol === "create") this.openPlayers();
                else if (symbol === "join") this.openKeypad();
                else this.popScene();
            }, "back");
        }

        openPlayers() {
            this._menu.setup("ห้องนี้เล่นกี่คน", [["2 คน", 2], ["3 คน", 3]], players => {
                if (players === "back") this.openRoot();
                else this.openStages(players);
            }, "back");
        }

        openStages(players) {
            const items = STAGES.map((stage, i) => [stage.name, "s" + i, !fieldOf(stage, players).error]);
            this._menu.setup("เลือกสมรภูมิ", items, symbol => {
                if (symbol === "back") {
                    this.openPlayers();
                    return;
                }
                this._net = new WarNet("host", { players, stage: Number(symbol.slice(1)) });
                this.openLobby([["คัดลอกลิงก์เชิญ", "copy"], ["ปิดห้อง", "leave"]]);
            }, "back");
        }

        openKeypad() {
            this._mode = "keypad";
            this._digits = "";
            this._keypad.show();
            this._keypad.activate();
            this._keypad.select(0);
        }

        pressKey(key) {
            if (key === "ลบ") {
                this._digits = this._digits.slice(0, -1);
            } else if (key === "ตกลง") {
                if (this._digits.length === ROOM_DIGITS) {
                    this._keypad.hide();
                    this._keypad.deactivate();
                    this.join(this._digits);
                    return;
                }
                SoundManager.playBuzzer();
            } else if (this._digits.length < ROOM_DIGITS) {
                this._digits += key;
            }
            this._keypad.activate();
        }

        join(code) {
            this._net = new WarNet("guest", { code });
            this.openLobby([["ออกจากห้อง", "leave"]]);
        }

        openLobby(items) {
            this._mode = "lobby";
            this._notice = "";
            this._menu.setup("", items, symbol => {
                if (symbol === "copy") {
                    this.copyInvite();
                    this.openLobbyAgain(items);
                } else {
                    this.leaveRoom();
                }
            }, "leave");
            this._menu.y = 420;
        }

        openLobbyAgain(items) {
            const notice = this._notice;
            this.openLobby(items);
            this._notice = notice;
        }

        leaveRoom() {
            this._net.close();
            this._net = null;
            this.openRoot();
        }

        copyInvite() {
            const web = location.protocol.startsWith("http");
            const text = web ? `${location.origin}${location.pathname}?room=${this._net.code}` : this._net.code;
            this._notice = web ? "คัดลอกลิงก์แล้ว ส่งให้เพื่อนได้เลย" : "คัดลอกรหัสแล้ว ส่งให้เพื่อนได้เลย";
            const fallback = () => {
                const area = document.createElement("textarea");
                area.value = text;
                document.body.appendChild(area);
                area.select();
                const done = document.execCommand("copy");
                area.remove();
                if (!done) this._notice = "คัดลอกไม่ได้ บอกรหัสให้เพื่อนแทน";
            };
            if (navigator.clipboard) navigator.clipboard.writeText(text).catch(fallback);
            else fallback();
        }

        update() {
            super.update();
            this.refreshText();
            const net = this._net;
            if (!net || !this.isActive()) return;
            if (net.error) {
                const message = net.error;
                net.close();
                this._net = null;
                this._mode = "error";
                SoundManager.playBuzzer();
                this._menu.setup(message, [["ตกลง", "ok"]], () => this.openRoot(), "ok");
                return;
            }
            if (net.isHost() && net.isFull() && !net.started) net.startGame();
            if (net.started) {
                playSe("Bell2");
                this._net = null;
                this._menu.hide();
                this._menu.deactivate();
                SceneManager.goto(Scene_WarBattle);
                SceneManager.prepareNextScene(net.stage, net.players, net);
            }
        }

        refreshText() {
            const net = this._net;
            const lines = [];
            if (this._mode === "keypad") {
                const shown = this._digits.padEnd(ROOM_DIGITS, "_").split("").join(" ");
                lines.push([""], ["ใส่รหัสห้อง 6 หลัก", 6, 24], [""], [shown, 0, 40]);
            } else if (this._mode === "lobby" && net && net.isHost()) {
                lines.push(
                    [""], ["รหัสห้อง", 6, 24], [""],
                    [net.online ? net.code.split("").join(" ") : "กำลังเปิดห้อง...", 0, 40], [""],
                    [`${STAGES[net.stage].name}   เข้ามาแล้ว ${net.joined}/${net.players} คน`, 3, 22],
                    ["เกมจะเริ่มเองเมื่อครบคน   อย่าปิดหน้านี้ระหว่างเล่น", 8],
                    [this._notice, 6]
                );
            } else if (this._mode === "lobby" && net) {
                lines.push([""], [`ห้อง ${net.code}`, 6, 24], [""]);
                if (net.side < 0) {
                    lines.push(["กำลังเข้าห้อง...", 0, 24]);
                } else {
                    lines.push(
                        [`คุณคือผู้เล่น ${net.side + 1}`, SIDE_TEXT[net.side], 28], [""],
                        [`${STAGES[net.stage].name}   เข้ามาแล้ว ${net.joined}/${net.players} คน`, 3, 22],
                        ["รอให้ครบคน เกมจะเริ่มเอง", 8]
                    );
                }
            }
            this._text.setLines(lines, 36);
        }
    }

    //=========================================================================
    // Scene_WarHelp: วิธีเล่น

    const HELP = [
        [
            ["วิธีเล่น", 6, 24], [""],
            ["เป้าหมาย: กำจัดผู้บัญชาการศัตรู (ตัวที่มีดาว) และปกป้องผู้บัญชาการของคุณ"],
            [""],
            ["1. ซื้อทหารแล้ววางในเขตของคุณ กด ดูสนามรบ เพื่อย้ายหรือคืนตัวที่วางแล้ว"],
            [ORDERS === 1 ? "2. สลับกันเดินทีละตัวแบบหมากรุก ช่องสีฟ้าคือช่องที่เดินได้"
                : `2. แต่ละตาสั่งได้ ${ORDERS || "2-3"} ตัว ตัวที่สั่งแล้วจะเป็นสีเทา ช่องสีฟ้าคือช่องที่เดินได้`],
            ["3. เมื่อเดินไปใกล้ศัตรู ตัวที่เดินเข้าไปได้ยิงก่อน กดยกเลิกถ้าไม่อยากยิง"],
            ["4. ถ้าเป้าหมายรอดและอยู่ในระยะ จะยิงสวนกลับ"],
            ["5. พลังโจมตี = แต้มลูกเต๋า + แต้มได้เปรียบ - ที่กำบัง (อย่างน้อย 1)"],
            ["6. กำจัดศัตรูได้เงินครึ่งหนึ่งของราคา กดปุ่ม + ซื้อทหาร เพื่อซื้อเพิ่มระหว่างรบ"],
            [""],
            ["กดช่องที่หมากยืนอยู่เพื่ออยู่กับที่ กดศัตรูเพื่อดูระยะเดิน", 8],
            ["กดยกเลิกเพื่อเปิดเมนู: ซื้อทหาร จบตา ยอมแพ้", 8],
            ["สนามใหญ่กว่าจอ: ลากสนาม หมุนล้อเมาส์ หรือกดแผนที่ย่อเพื่อเลื่อน", 8],
            ["ออนไลน์: คนหนึ่งสร้างห้อง แล้วส่งลิงก์หรือรหัส 6 หลักให้เพื่อน", 8],
            [`ครบ ${ROUND_LIMIT} รอบแล้วยังไม่จบ ฝ่ายที่กำลังเหลือมากกว่าชนะ`, 8],
            ["เล่น 3 คน: ใครเสียผู้บัญชาการ กองทัพนั้นออกจากสนาม คนสุดท้ายที่เหลือชนะ", 8]
        ],
        [["คน", 6, 24]],
        [["รถ", 6, 24]],
        [["เรือ และ เครื่องบิน", 6, 24]],
        [
            ["หมอกสงครามและหน่วยพิเศษ", 6, 24], [""],
            ["คุณเห็นศัตรูเฉพาะในระยะมองเห็นของทหารคุณ ช่องมืดคือช่องที่มองไม่เห็น"],
            ["ถ้ายิงจากที่ที่ศัตรูมองไม่เห็น ศัตรูจะไม่รู้ว่าใครยิง และยิงสวนไม่ได้"],
            ["ถ้าเดินไปชนศัตรูที่ซ่อนอยู่ หมากจะหยุดตรงนั้น"],
            [""],
            ["หน่วยสอดแนม / เครื่องบินสอดแนม   มองไกล จับหน่วยซ่อนตัวและระเบิดได้"],
            ["สายลับ   ศัตรูเห็นเมื่ออยู่ติดกันเท่านั้น"],
            [`           ล้วงข้อมูลศัตรูที่อยู่ติดกัน: ขโมยเงิน ${SPY.money} และเห็นทั้งกองทัพ ${SPY.rounds} รอบ`],
            ["หน่วยรบพิเศษ   ซ่อนตัวเหมือนสายลับ โจมตีแล้วไม่ถูกยิงสวน"],
            [`ระเบิด   ทหารช่างและหน่วยรบพิเศษวางในช่องติดกัน ลูกละ ${BOMB.cost} เงิน`],
            [`           ศัตรูที่เดินผ่านโดน ${BOMB.dice} ลูกเต๋า วางค้างได้ ${BOMB.limit} ลูก อากาศยานไม่โดน`],
            [""],
            ["ทหารช่างกู้ระเบิดที่มองเห็นได้ บนภูเขาทหารมองไกลขึ้น 1 ช่อง", 8]
        ],
        [
            ["ภูมิประเทศ", 6, 24], [""],
            ["ถนน / สะพาน   รถทุกชนิดเสียแรงเดินครึ่งเดียว"],
            ["ป่า   ลดความเสียหาย 1   เข้าได้เฉพาะคน และรถตีนตะขาบ (เดินช้า)"],
            ["นาข้าว   รถติดหล่ม เข้าได้เฉพาะคน (เดินช้า) และรถสะเทินน้ำ"],
            ["ทราย   รถล้อติดทราย ใช้รถทะเลทราย รถตีนตะขาบ หรือคน (เดินช้า)"],
            ["เมือง   ลดความเสียหาย 2"],
            ["ภูเขา   ลดความเสียหาย 2   รถขึ้นไม่ได้  ตัวที่ยิงไกลยิงไกลขึ้น 1 ช่อง"],
            ["แม่น้ำ   ข้ามได้เฉพาะเรือ ทหารเรือ ทหารช่าง หน่วยรบพิเศษ รถสะเทินน้ำ"],
            ["ทะเล   เข้าได้เฉพาะเรือ ทหารเรือ และรถสะเทินน้ำ"],
            ["ฝน / พายุ   ทุกหน่วยมองเห็นสั้นลง  อากาศยานบินช้าลง 2 และยิงเบาลง 2"],
            ["           รถล้อติดโคลนบนที่ราบ  หน่วยที่มีเรดาร์ไม่ได้รับผล"],
            ["ทหารช่างสร้างสะพานข้ามแม่น้ำ และปูทางบนนาข้าวหรือทรายได้"],
            [""],
            ["อากาศยานผ่านได้ทุกอย่าง ทหารอากาศก็เช่นกันแต่ต้องลงบนพื้นดิน", 8],
            ["ที่กำบังไม่มีผลกับอากาศยาน", 8],
            [`ผู้บัญชาการที่มีเพื่อนอยู่ติดกัน ลดความเสียหายเพิ่มอีก ${GUARD}`, 8]
        ]
    ];

    class Scene_WarHelp extends Scene_War {
        create() {
            super.create();
            const top = this.buttonAreaBottom();
            this._window = new Window_WarText(
                new Rectangle(0, top, Graphics.boxWidth, Graphics.boxHeight - top));
            this.addWindow(this._window);
            this._hint = new Window_WarText(new Rectangle(0, 0, Graphics.boxWidth - 166, top));
            this.addWindow(this._hint);
            this.showPage(0);
        }

        showPage(page) {
            this._page = page;
            this._window.setLines(HELP[page], 31);
            this._hint.setLines([[`หน้า ${page + 1}/${HELP.length}   กดซ้าย/ขวา หรือแตะเพื่อเปลี่ยนหน้า`]]);
            const [people, vehicles, ships, aircraft] = BRANCHES.map(branch => branch.types);
            const lists = [null, ["commander", ...people], vehicles, [...ships, ...aircraft]];
            if (lists[page]) this.drawUnits(lists[page]);
        }

        drawUnits(types) {
            const w = this._window;
            types.forEach((type, i) => {
                const u = UNITS[type];
                const y = 40 + i * 38;
                w.contents.blt(makeUnitBitmap(type, 0, 30), 0, 0, 30, 30, 0, y + 2);
                w.contents.fontSize = 15;
                const text = (value, x, width, color = 0) => {
                    w.changeTextColor(ColorManager.textColor(color));
                    w.drawText(value, x, y, width);
                };
                text(u.name, 36, 122, 6);
                text(u.cost ? `${u.cost} เงิน` : "-", 162, 62);
                text(`พลัง ${u.hp}`, 228, 54);
                text(`เดิน ${u.mv}`, 286, 46);
                text(`ยิง ${!u.dice ? "-" : u.min ? `${u.min}-${u.range}` : u.range}`, 334, 44);
                text(`เต๋า ${u.dice}`, 380, 42);
                text(`เห็น ${u.sight}`, 426, 46);
                text(u.note, 478, w.innerWidth - 478, 8);
            });
        }

        update() {
            super.update();
            if (Input.isTriggered("cancel") || TouchInput.isCancelled()) {
                SoundManager.playCancel();
                this.popScene();
                return;
            }
            const tapped = TouchInput.isTriggered() && TouchInput.y > this.buttonAreaBottom();
            const step = Input.isRepeated("left") ? -1
                : Input.isRepeated("right") || Input.isTriggered("ok") || tapped ? 1 : 0;
            if (step) {
                SoundManager.playCursor();
                this.showPage((this._page + step + HELP.length) % HELP.length);
            }
        }
    }

    //=========================================================================
    // Sprite_WarWeather: ฝน พายุทราย พายุหิมะ ทับบนกรอบสนาม

    class Sprite_WarWeather extends TilingSprite {
        constructor(w, h) {
            super();
            this.move(0, 0, w, h);
            this.opacity = 0;
        }

        setKind(kind) {
            if (kind === this._kind) return;
            this._kind = kind;
            const size = 192;
            const b = new Bitmap(size, size);
            const c = b.context;
            b.fillAll({ rain: "rgba(30, 50, 90, 0.22)", sand: "rgba(190, 140, 60, 0.3)",
                snow: "rgba(200, 215, 240, 0.22)" }[kind]);
            const streak = { rain: [-7, 22], sand: [40, 5], snow: [0, 0] }[kind];
            c.strokeStyle = kind === "rain" ? "rgba(200, 225, 255, 0.65)" : "rgba(255, 230, 170, 0.5)";
            c.fillStyle = "rgba(255, 255, 255, 0.9)";
            c.lineWidth = 2;
            for (let i = 0; i < 26; i++) {
                // ให้อยู่ในขอบภาพ ต่อกันได้ไม่ขาด
                const x = 10 + (i * i * 37 + i * 53) % (size - 56);
                const y = 4 + (i * 6.2) % (size - 32);
                c.beginPath();
                if (kind === "snow") {
                    c.arc(x, y, 1.5 + (i % 3), 0, Math.PI * 2);
                    c.fill();
                } else {
                    c.moveTo(x, y);
                    c.lineTo(x + streak[0], y + streak[1]);
                    c.stroke();
                }
            }
            b.baseTexture.update();
            this.bitmap = b;
            this._speed = { rain: [4, -14], sand: [-13, -1], snow: [2, -3] }[kind];
        }

        advance({ kind, active }) {
            this.setKind(kind);
            this.opacity = (this.opacity + (active ? 8 : -8)).clamp(0, 255);
            this.origin.x += this._speed[0];
            this.origin.y += this._speed[1];
        }
    }

    //=========================================================================
    // Sprite_WarMap: แผนที่ย่อ กดเพื่อเลื่อนกล้อง

    class Sprite_WarMap extends Sprite {
        constructor(maxWidth, maxHeight) {
            super();
            this._cell = Math.min(maxWidth / COLS, maxHeight / ROWS);
            this.bitmap = new Bitmap(Math.ceil(COLS * this._cell), Math.ceil(ROWS * this._cell));
            this._frameBox = new Sprite(new Bitmap(this.bitmap.width, this.bitmap.height));
            this.addChild(this._frameBox);
        }

        // field: ภาพสนามเต็ม, units: หมากที่คนดูมองเห็น, seen(pos): ช่องนั้นมองเห็นหรือไม่
        redraw(field, units, seen) {
            const c = this._cell;
            const b = this.bitmap;
            const box = (pos, inset, color) => {
                const x = (pos % COLS) * c;
                const y = Math.floor(pos / COLS) * c;
                b.fillRect(x + inset, y + inset, Math.ceil(c) - inset * 2, Math.ceil(c) - inset * 2, color);
            };
            b.clear();
            b.blt(field, 0, 0, field.width, field.height, 0, 0, b.width, b.height);
            for (let pos = 0; pos < COLS * ROWS; pos++) {
                if (!seen(pos)) box(pos, 0, "rgba(8, 10, 24, 0.5)");
            }
            for (const u of units) {
                box(u.pos, 0, u.type === "commander" ? "#ffffff" : INK);
                box(u.pos, 1, SIDE_COLORS[u.side].main);
            }
        }

        showView(x, y) {
            const key = x + "," + y;
            if (key === this._viewKey) return;
            this._viewKey = key;
            const scale = this._cell / TILE;
            const b = this._frameBox.bitmap;
            b.clear();
            b.strokeRect(x * scale + 1, y * scale + 1,
                VIEW_COLS * this._cell - 2, VIEW_ROWS * this._cell - 2, "#ffffff");
        }

        // ช่องที่กำลังกดอยู่ หรือ -1
        pressedTile() {
            if (!this.visible || !(TouchInput.isPressed() || TouchInput.isTriggered())) return -1;
            const x = Math.floor((TouchInput.x - this.x) / this._cell);
            const y = Math.floor((TouchInput.y - this.y) / this._cell);
            return x >= 0 && y >= 0 && x < COLS && y < ROWS ? y * COLS + x : -1;
        }
    }

    //=========================================================================
    // Scene_WarBattle: วางกำลังและสนามรบ
    // phase: "shop" เลือกซื้อ, "view" ดูสนามก่อนรบ, "place" วางหมาก, "select" เลือกหมาก,
    //        "move" เลือกช่องเดิน, "option" เลือกเป้าหมาย, "over" จบ

    class Scene_WarBattle extends Scene_War {
        prepare(stageIndex, players = 1, net = null, level = 1) {
            this._stageIndex = stageIndex;
            this._players = players;
            this._net = net;
            this._level = level; // ระดับความยาก ใช้เมื่อเล่นกับ AI
        }

        // ฝ่ายของคนที่กำลังถือเครื่องอยู่
        me() {
            if (this._net) return this._net.side;
            return this._deploying ? this._deploySide : this._engine.side;
        }

        sideName(side) {
            if (this._players === 1) return side === 0 ? "คุณ" : "ศัตรู";
            if (this._net && side === this._net.side) return "คุณ";
            return `ผู้เล่น ${side + 1}`;
        }

        create() {
            super.create();
            this._field = fieldOf(STAGES[this._stageIndex], this._players);
            setBoardSize(this._field.cols, this._field.rows);
            this._tiles = loadTiles(this._field.tilesetId);
            this._bitmaps = {};
            this.createBoard();
            this.createWindows();
        }

        start() {
            super.start();
            const stage = STAGES[this._stageIndex];
            AudioManager.playBgm({ name: stage.bgm, volume: 70, pitch: 100, pan: 0 });
            this.setupBattle();
        }

        setupBattle() {
            this._engine = new WarEngine(this._players === 1 ? stageAt(this._stageIndex, this._level) : STAGES[this._stageIndex],
                this._players, this._field);
            this._tileData = this._field.data.slice();
            for (const side of this._engine.sides) {
                if (this._engine.isAI(side)) this._engine.buyArmy(side);
            }
            this._deploying = true;
            this._deploySide = this._net ? this._net.side : 0;
            this._awaiting = false;
            this._curtain = false;
            this._eyes = this._deploySide;
            this._armies = {};
            this._left = [];
            this._gameNo = this._net ? this._net.gameNo : 0;
            this._bannerKey = "";
            this._cursor = this._engine.homes[0];
            this._placing = null;
            this._reinforce = false;
            this._lifted = null;
            this._sequence = null;
            this._logs = this._engine.sides.map(() => []);
            this.clearSelection();
            this.refreshTerrain();
            this.beginDeploy(this._deploySide);
        }

        // ออนไลน์: เป็นตาของเครื่องนี้หรือไม่ (เล่นเครื่องเดียวเป็นจริงเสมอ)
        isMyTurn() {
            return !this._net || this._deploying || this._engine.side === this._net.side;
        }

        //----------------------------------------------------------- การมองเห็น

        // ฝ่ายที่กำลังดูหน้าจออยู่ -1 = ไม่ให้ใครเห็นอะไร (กำลังส่งเครื่อง)
        viewer() {
            return this._curtain ? -1 : this._eyes;
        }

        // จบเกมแล้ว หรือแพ้แล้วกำลังดูคนอื่นเล่น เห็นได้ทั้งสนาม
        seesAll() {
            const out = this._net && !this._deploying && !this._engine.commander(this._eyes);
            return this._phase === "over" || !!out;
        }

        canSee(unit) {
            if (this._curtain) return false;
            if (this.seesAll() || unit.side === this._eyes) return true;
            if (this._deploying) return !FOG && (unit.type === "commander" || this._engine.isAI(unit.side));
            return this._engine.sees(this._eyes, unit);
        }

        // หมากในช่องนี้เท่าที่คนดูมองเห็น
        seenAt(pos) {
            return this._engine.units.find(u => u.pos === pos && this.canSee(u));
        }

        refreshView() {
            const engine = this._engine;
            const eyes = this.viewer();
            const fighting = !this._deploying && this.isMyTurn();
            for (const sprite of this._unitLayer.children) {
                sprite.visible = this.canSee(sprite.unit);
                // หมากที่สั่งไปแล้วในตานี้เป็นสีหม่น
                sprite.setDone(fighting && engine.acted.includes(sprite.unit.id));
            }
            const fog = this._fog.bitmap;
            fog.clear();
            for (let pos = 0; pos < COLS * ROWS; pos++) {
                if (this.seesAll() || (eyes >= 0 && engine.tileSeen(eyes, pos))) continue;
                fog.fillRect((pos % COLS) * TILE, Math.floor(pos / COLS) * TILE, TILE, TILE,
                    "rgba(8, 10, 24, 0.55)");
            }
            this._map.redraw(this._terrainSprite.bitmap, engine.units.filter(u => this.canSee(u)),
                pos => this.seesAll() || (eyes >= 0 && engine.tileSeen(eyes, pos)));
            const bombs = this._bombLayer.bitmap;
            bombs.clear();
            for (const bomb of engine.bombs) {
                if (!this.seesAll() && (eyes < 0 || !engine.seesBomb(eyes, bomb))) continue;
                drawBomb(bombs, (bomb.pos % COLS) * TILE, Math.floor(bomb.pos / COLS) * TILE,
                    SIDE_COLORS[bomb.side].main);
            }
        }

        // เล่นเครื่องเดียวกันหลายคน: ปิดสนามจนกว่าคนถัดไปจะพร้อม
        openCurtain(side) {
            this._curtain = true;
            this._phase = "handoff";
            this._unit = null;
            // ไม่ให้เห็นว่าคนก่อนหน้ากำลังดูตรงไหน
            this._cursor = this._engine.homes[side];
            this.centerOn(this._cursor, true);
            this.refreshMarks();
            this.refreshView();
            this._menu.setup(`ส่งเครื่องให้ผู้เล่น ${side + 1}`, [["พร้อมเล่น", "ready"]], () => {
                this._curtain = false;
                this._eyes = side;
                this._cursor = this._engine.commander(side).pos;
                this.centerOn(this._cursor, true);
                this.clearSelection();
                this.refreshView();
            }, "ready");
        }

        // ให้แต่ละคนวางกำลังทีละฝ่าย โดยไม่เห็นกำลังของคนก่อนหน้า
        beginDeploy(side) {
            this._deploySide = side;
            this._eyes = side;
            this._cursor = this._engine.homes[side];
            this.centerOn(this._cursor, true);
            this.refreshUnits();
            const last = !this._net && !this._engine.sides.some(s => s > side && !this._engine.isAI(s));
            const open = () => this.openShop(last ? "เริ่มรบ" : "วางเสร็จแล้ว");
            if (this._players === 1 || this._net) {
                open();
                return;
            }
            this._phase = "handoff";
            this._shop.hide();
            this._shop.deactivate();
            this._info.show();
            this.refreshMarks();
            const items = [["พร้อมวางกำลัง", "ready"]];
            this._menu.setup(`ส่งเครื่องให้ผู้เล่น ${side + 1}`, items, open, "ready");
        }

        //----------------------------------------------------------- สร้างหน้าจอ

        createBoard() {
            const w = COLS * TILE;
            const h = ROWS * TILE;
            const viewW = VIEW_COLS * TILE;
            const viewH = VIEW_ROWS * TILE;
            // _board คือกรอบที่เห็นบนจอ, _world คือสนามทั้งหมดซึ่งเลื่อนตามกล้อง
            this._board = new Sprite();
            this._board.x = 8;
            this._board.y = Graphics.height - viewH - 6;
            this._world = new Sprite();
            const frame = new PIXI.Graphics();
            frame.beginFill(0xffffff);
            frame.drawRect(0, 0, viewW, viewH);
            frame.endFill();
            this._board.addChild(this._world);
            this._board.addChild(frame);
            this._world.mask = frame;
            this._camera = { x: 0, y: 0, goalX: 0, goalY: 0 };
            this.addChildAt(this._board, this.getChildIndex(this._windowLayer));
            this._terrainSprite = new Sprite(new Bitmap(w, h));
            this._fog = new Sprite(new Bitmap(w, h));
            this._bombLayer = new Sprite(new Bitmap(w, h));
            this._marks = new Sprite(new Bitmap(w, h));
            this._unitLayer = new Sprite();
            this._cursorSprite = new Sprite(new Bitmap(TILE, TILE));
            this._cursorSprite.bitmap.fillAll("#ffffff");
            this._cursorSprite.bitmap.clearRect(3, 3, TILE - 6, TILE - 6);
            this._effects = new Sprite();
            this._dice = new Sprite(new Bitmap(300, 112));
            this._dice.x = (viewW - 300) / 2;
            this._dice.visible = false;
            for (const s of [this._terrainSprite, this._fog, this._marks, this._bombLayer, this._unitLayer,
                this._cursorSprite, this._effects]) {
                this._world.addChild(s);
            }
            this._weather = new Sprite_WarWeather(viewW, viewH);
            this._board.addChild(this._weather);
            this._board.addChild(this._dice);
        }

        updateWeather() {
            const weather = this._engine.forecast();
            this._weather.advance(weather);
            const name = weather.active ? WEATHER[weather.kind].bgs : "";
            if (name === this._bgs) return;
            this._bgs = name;
            if (name) AudioManager.playBgs({ name, volume: 40, pitch: 100, pan: 0 });
            else AudioManager.fadeOutBgs(1);
        }

        terminate() {
            super.terminate();
            AudioManager.stopBgs();
        }

        weatherText() {
            const { kind, active, left } = this._engine.forecast();
            const { name } = WEATHER[kind];
            return active ? `${name} อีก ${left} รอบหยุด` : `${name}ในอีก ${left} รอบ`;
        }

        createWindows() {
            const x = 8 + VIEW_COLS * TILE + 6;
            const top = this.buttonAreaBottom();
            const side = new Rectangle(x, top, Graphics.boxWidth - x, Graphics.boxHeight - top);
            this._bar = new Window_WarText(new Rectangle(0, 0, x - 6, 82));
            this.addWindow(this._bar);
            this._info = new Window_WarText(side);
            this.addWindow(this._info);
            this._detail = new Window_WarUnit(side);
            this._detail.hide();
            this.addWindow(this._detail);
            this._shop = new Window_WarShop(new Rectangle(0, 82, x - 6, Graphics.boxHeight - 82));
            this._shop.backOpacity = 255;
            this._shop.detail = this._detail;
            this._shop.setHandler("unit", () => this.choosePurchase());
            this._shop.setHandler("tab", () => {
                this._shop.select(BRANCHES.length);
                this._shop.activate();
            });
            this._shop.setHandler("view", () => this.openField());
            this._shop.setHandler("done", () => this.finishShop());
            this._shop.setHandler("cancel", () => {
                if (this._reinforce) this.finishShop();
                else this.openMenu();
            });
            this.addWindow(this._shop);
            this._menu = new Window_WarMenu(new Rectangle(0, 0, 460, 200));
            this._menu.backOpacity = 255;
            this._menu.hide();
            this._menu.deactivate();
            this.addWindow(this._menu);
            this.createSidePanel(side);
        }

        // แผนที่ย่อและปุ่มที่วางทับแผงด้านขวา
        createSidePanel(rect) {
            const left = rect.x + this._windowLayer.x + this._info.padding;
            const bottom = rect.y + this._windowLayer.y + rect.height - this._info.padding;
            const width = this._info.innerWidth;
            this._map = new Sprite_WarMap(width, 150);
            this._map.x = left + (width - this._map.width) / 2;
            this._map.y = bottom - this._map.height;
            this._backButton = new Sprite_WarButton("◀ เลือกหน่วย", width, 44, "#2c4f86", "#8fb9ff", () => {
                SoundManager.playCancel();
                this.backToShop();
            });
            this._startButton = new Sprite_WarButton("วางเสร็จแล้ว ▶", width, 44, "#2f7d3b", "#9be28d", () => {
                SoundManager.playOk();
                this.finishShop();
            });
            this._backButton.x = this._startButton.x = left;
            this._startButton.y = this._map.y - 56;
            this._backButton.y = this._startButton.y - 50;
            const at = this.getChildIndex(this._windowLayer) + 1;
            // ปุ่มยกเลิกอยู่มุมขวาล่างของแถบบน
            this._cancelOrder = new Sprite_WarButton("✕ ยกเลิก", 120, 36, "#7a2f2a", "#ff9a8a", () => {});
            this._cancelOrder.x = this._windowLayer.x + this._bar.width - 132;
            this._cancelOrder.y = this._windowLayer.y + this._bar.height - 46;
            // ปุ่มซื้อทหารระหว่างรบ อยู่ที่เดียวกันและสลับกันแสดง
            this._buyButton = new Sprite_WarButton("+ ซื้อทหาร", 120, 36, "#2f7d3a", "#9df0a6", () => {});
            this._buyButton.position.copyFrom(this._cancelOrder.position);
            for (const s of [this._map, this._backButton, this._startButton, this._cancelOrder, this._buyButton]) {
                this.addChildAt(s, at);
            }
        }

        updateSidePanel() {
            const open = this._info.visible && !this._menu.visible;
            this._map.visible = this._info.visible;
            this._map.showView(Math.round(this._camera.x), Math.round(this._camera.y));
            this._backButton.visible = open && this._phase === "view";
            this._cancelOrder.visible = open && !this._sequence && ["move", "option"].includes(this._phase);
            const buying = open && !this._sequence && this._phase === "select" && this.isMyTurn();
            if (buying && !this._buyButton.visible) this._buyButton.opacity = this.canReinforce() ? 255 : 110;
            this._buyButton.visible = buying;
            this._startButton.visible = open && this._phase === "view" && !this._reinforce;
        }

        //----------------------------------------------------------- กล้อง

        moveCamera(x, y, instant = false) {
            const cam = this._camera;
            cam.goalX = x.clamp(0, Math.max(0, (COLS - VIEW_COLS) * TILE));
            cam.goalY = y.clamp(0, Math.max(0, (ROWS - VIEW_ROWS) * TILE));
            if (instant) {
                cam.x = cam.goalX;
                cam.y = cam.goalY;
            }
        }

        centerOn(pos, instant = false) {
            this.moveCamera((pos % COLS + 0.5 - VIEW_COLS / 2) * TILE,
                (Math.floor(pos / COLS) + 0.5 - VIEW_ROWS / 2) * TILE, instant);
        }

        // เลื่อนเท่าที่จำเป็นให้ช่องนี้อยู่ในจอ ห่างขอบอย่างน้อย margin ช่อง
        lookAt(pos, margin = 1) {
            const fit = (goal, cell, view) =>
                goal.clamp((cell + 1 + margin - view) * TILE, (cell - margin) * TILE);
            this.moveCamera(fit(this._camera.goalX, pos % COLS, VIEW_COLS),
                fit(this._camera.goalY, Math.floor(pos / COLS), VIEW_ROWS));
        }

        *panTo(pos) {
            this.lookAt(pos, 2);
            const cam = this._camera;
            while (cam.x !== cam.goalX || cam.y !== cam.goalY) yield;
        }

        updateCamera() {
            const cam = this._camera;
            this.updateDrag();
            for (const [now, goal] of [["x", "goalX"], ["y", "goalY"]]) {
                const rest = cam[goal] - cam[now];
                cam[now] = Math.abs(rest) < 1 ? cam[goal] : cam[now] + rest * 0.25;
            }
            this._world.x = -Math.round(cam.x);
            this._world.y = -Math.round(cam.y);
        }

        // ลากสนาม หมุนล้อเมาส์ หรือกดแผนที่ย่อเพื่อเลื่อนกล้อง
        updateDrag() {
            const cam = this._camera;
            if (this._menu.active || this._shop.active || this._curtain) {
                this._drag = null;
                return;
            }
            const inside = this.touchedTile() >= 0;
            if (TouchInput.isTriggered() && inside) {
                this._drag = { x: TouchInput.x, y: TouchInput.y, camX: cam.x, camY: cam.y };
            }
            if (!TouchInput.isPressed()) this._drag = null;
            const mapTile = this._map.pressedTile();
            if (this._drag) {
                const dx = this._drag.x - TouchInput.x;
                const dy = this._drag.y - TouchInput.y;
                if (Math.max(Math.abs(dx), Math.abs(dy)) > TouchInput.moveThreshold) this._drag.moved = true;
                if (this._drag.moved) this.moveCamera(this._drag.camX + dx, this._drag.camY + dy, true);
            } else if (mapTile >= 0) {
                this.centerOn(mapTile);
            } else if (inside && (TouchInput.wheelX || TouchInput.wheelY)) {
                this.moveCamera(cam.goalX + Math.sign(TouchInput.wheelX) * TILE * 2,
                    cam.goalY + Math.sign(TouchInput.wheelY) * TILE * 2);
            }
        }

        unitBitmap(type, side) {
            const key = type + side;
            return this._bitmaps[key] || (this._bitmaps[key] = makeUnitBitmap(type, side, 42));
        }

        refreshTerrain() {
            drawField(this._terrainSprite.bitmap, this._tileData, this._tiles);
        }

        refreshUnits() {
            this._unitLayer.removeChildren();
            for (const u of this._engine.units) this.addUnitSprite(u);
            this.refreshView();
        }

        addUnitSprite(unit) {
            this._unitLayer.addChild(new Sprite_WarUnit(unit, this.unitBitmap(unit.type, unit.side)));
        }

        spriteOf(unit) {
            return this._unitLayer.children.find(s => s.unit === unit);
        }

        //----------------------------------------------------------- ซื้อและวาง

        openShop(lastLabel) {
            this._phase = "shop";
            this._shop.setEngine(this._engine, this.me(), lastLabel);
            this._shop.show();
            this._shop.activate();
            this._info.hide();
            this.refreshMarks();
        }

        choosePurchase() {
            this._placing = this._shop.currentType();
            this._phase = "place";
            this._shop.hide();
            this._detail.show();
            const tiles = this._engine.deployTiles(this._placing, this.me());
            if (!tiles.includes(this._cursor)) this._cursor = tiles[0];
            this.lookAt(this._cursor);
            this.refreshMarks();
        }

        finishShop() {
            if (!this._reinforce && this._engine.units.filter(u => u.side === this.me()).length < 2) {
                SoundManager.playBuzzer();
                this.backToShop();
                this._shop.selectSymbol("done");
                this._notice = "ต้องซื้อทหารอย่างน้อย 1 ตัว";
                return;
            }
            this._placing = null;
            if (this._net && this._deploying) {
                this.sendArmy();
                return;
            }
            if (this._deploying) {
                const next = this._engine.sides.find(s => s > this._deploySide && !this._engine.isAI(s));
                if (next !== undefined) {
                    this.beginDeploy(next);
                    return;
                }
                this._deploying = false;
                if (this._players === 1 || !FOG) this._eyes = 0;
                this._cursor = this._engine.homes[0];
                this.centerOn(this._cursor);
                this.refreshUnits();
            }
            this._reinforce = false;
            this._shop.hide();
            this._shop.deactivate();
            this._info.show();
            this.clearSelection();
        }

        // ดูสนามรบก่อนเริ่ม ย้ายหรือคืนหมากที่วางไว้ได้
        openField() {
            this._phase = "view";
            this._placing = null;
            this._shop.hide();
            this._shop.deactivate();
            this._info.show();
            this.refreshMarks();
            this.refreshView();
        }

        updateView() {
            if (this._backButton.tryClick() || this._startButton.tryClick()) return;
            if (this.isCancelPressed()) {
                SoundManager.playCancel();
                this.backToShop();
                return;
            }
            const pos = this.pickedTile();
            const unit = pos >= 0 && this.seenAt(pos);
            if (!unit || this._reinforce || unit.side !== this.me() || unit.type === "commander") return;
            // หยิบขึ้นมาเพื่อย้ายที่
            SoundManager.playOk();
            this._engine.refund(unit);
            this._lifted = { type: unit.type, pos };
            this._placing = unit.type;
            this._phase = "place";
            this._info.hide();
            this._detail.show();
            this.refreshUnits();
            this.refreshMarks();
        }

        // วางหมากที่หยิบมาลงที่ pos แล้วกลับไปดูสนาม
        dropLifted(pos) {
            this._engine.deploy(this._lifted.type, this.me(), pos);
            this._lifted = null;
            this._detail.hide();
            this.refreshUnits();
            this.openField();
        }

        updateLifted() {
            const sell = TouchInput.isClicked() && this._detail.isFooterTouched();
            if (sell) {
                playSe("Coin");
                this._lifted = null;
                this._detail.hide();
                this.openField();
                return;
            }
            if (this.isCancelPressed()) {
                SoundManager.playCancel();
                this.dropLifted(this._lifted.pos);
                return;
            }
            const pos = this.pickedTile();
            if (pos < 0) return;
            if (this._engine.deployTiles(this._lifted.type, this.me()).includes(pos)) {
                playSe("Equip1");
                this.dropLifted(pos);
            } else {
                SoundManager.playBuzzer();
            }
        }

        updatePlace() {
            if (this._lifted) {
                this.updateLifted();
                return;
            }
            const back = TouchInput.isClicked() && this._detail.isTouchedInside();
            if (back || this.isCancelPressed()) {
                SoundManager.playCancel();
                this.backToShop();
                return;
            }
            const pos = this.pickedTile();
            if (pos < 0) return;
            const unit = this._engine.unitAt(pos);
            if (unit && unit.side === this.me() && unit.type !== "commander" && !this._reinforce) {
                this._engine.refund(unit);
                playSe("Coin");
                this.afterPlacement();
            } else if (this._engine.deployTiles(this._placing, this.me()).includes(pos) &&
                this._engine.canDeploy(this._placing, this.me())) {
                if (this._reinforce) {
                    const order = { deploy: this._placing, to: pos };
                    this.finishShop();
                    this.submit(order);
                    return;
                }
                this._engine.deploy(this._placing, this.me(), pos);
                playSe("Equip1");
                this.afterPlacement();
            } else {
                SoundManager.playBuzzer();
            }
        }

        afterPlacement() {
            this.refreshUnits();
            this._shop.refresh();
            if (this._engine.canDeploy(this._placing, this.me())) this.refreshMarks();
            else this.backToShop();
        }

        backToShop() {
            this._placing = null;
            this._phase = "shop";
            this._info.hide();
            this._shop.refresh();
            this._shop.show();
            this._shop.activate();
            this.refreshMarks();
        }

        //----------------------------------------------------------- สั่งหมาก

        clearSelection() {
            this._phase = this._awaiting ? "waiting" : "select";
            this._unit = null;
            this._reach = null;
            this._viewed = null;
            this._options = [];
            if (this._engine.pending && this.isMyTurn() && !this._engine.isAI(this._engine.side)) {
                this.openOptions();
            }
            this.refreshMarks();
        }

        // หมากเดินถึงแล้ว ให้เลือกเป้าหมายหรือสิ่งที่จะทำ
        openOptions() {
            const unit = this._engine.pendingUnit();
            this._unit = unit;
            this._phase = "option";
            this._options = this._engine.optionsFrom(unit, unit.pos);
            this._aiming = this._options.length > 0 && this._options[0].kind === "attack";
            this._cursor = this._aiming ? this._options[0].pos : unit.pos;
            this.lookAt(this._cursor);
        }

        selectUnit(unit) {
            this._unit = unit;
            this._viewed = null;
            this._reach = this._engine.reachable(unit);
            this._phase = "move";
            SoundManager.playOk();
            this.refreshMarks();
        }

        canReinforce() {
            return SHOP.some(t => this._engine.canDeploy(t, this.me()));
        }

        openReinforce() {
            this._viewed = null;
            this._reinforce = true;
            this.openShop("ยกเลิก");
        }

        updateSelect() {
            if (this._buyButton.tryClick() || (this._buyButton.visible && Input.isTriggered("warBuy"))) {
                if (this.canReinforce()) {
                    SoundManager.playOk();
                    this.openReinforce();
                } else {
                    SoundManager.playBuzzer();
                }
                return;
            }
            if (this.isCancelPressed()) {
                SoundManager.playCancel();
                if (this._viewed) this.clearSelection();
                else this.openMenu();
                return;
            }
            const pos = this.pickedTile();
            if (pos < 0) return;
            const unit = this.seenAt(pos);
            if (unit && this.isMyTurn() && this._engine.readyUnits().includes(unit)) {
                this.selectUnit(unit);
            } else if (unit && (unit.side !== this.me() || !this.isMyTurn())) {
                SoundManager.playCursor();
                this._viewed = unit;
                this.refreshMarks();
            } else {
                this.clearSelection();
            }
        }

        updateMove() {
            if (this.isCancelPressed()) {
                SoundManager.playCancel();
                this.clearSelection();
                return;
            }
            const pos = this.pickedTile();
            if (pos < 0) return;
            const other = this.seenAt(pos);
            if (this._reach.has(pos)) {
                this.orderMove(pos);
            } else if (other && other.side !== this.me()) {
                const to = this.bestTileAgainst(other);
                if (to >= 0) this.orderMove(to, other);
                else SoundManager.playBuzzer();
            } else if (other && this._engine.readyUnits().includes(other)) {
                this.selectUnit(other);
            } else {
                SoundManager.playBuzzer();
            }
        }

        // ช่องที่เดินไปยิงเป้าหมายได้ เลือกที่กำบังดีที่สุดแล้วใกล้ที่สุด
        bestTileAgainst(target) {
            let best = -1;
            let bestScore = -Infinity;
            for (const [pos, node] of this._reach) {
                if (!this._engine.targetsFrom(this._unit, pos).includes(target)) continue;
                const score = TERRAIN[this._engine.terrain[pos]].def * 10 - node.cost;
                if (score > bestScore) {
                    best = pos;
                    bestScore = score;
                }
            }
            return best;
        }

        orderMove(pos, target) {
            const option = target ? { kind: "attack", pos: target.pos } : null;
            this.submit({ unit: this._unit, to: pos, option });
        }

        updateOption() {
            const pos = this.pickedTile();
            const cancel = this.isCancelPressed();
            const option = !cancel && this._options.find(o => o.pos === pos);
            if (cancel) SoundManager.playCancel();
            if (option || cancel || pos === this._unit.pos) {
                this.submit({ act: option || null });
            } else if (pos >= 0) {
                SoundManager.playBuzzer();
            }
        }

        //----------------------------------------------------------- ส่งคำสั่ง

        // ทุกคำสั่งของผู้เล่นผ่านที่นี่ ออนไลน์ต้องให้ host เรียงลำดับก่อนจึงเล่นได้
        submit(order) {
            if (!this._net) {
                this.perform(order);
            } else if (this._net.isHost()) {
                this.sequenceOrder(order);
            } else {
                this._net.broadcast({ t: "order", order: this._engine.encodeOrder(order) });
                this._awaiting = true;
                this._phase = "waiting";
                this._options = [];
                this._reach = null;
                this.refreshMarks();
            }
        }

        sequenceOrder(order) {
            this._net.broadcast({ t: "do", order: this._engine.encodeOrder(order), hash: this._hash });
            this.perform(order);
        }

        perform(order) {
            this._awaiting = false;
            if (order.pass) {
                this.addLog(`${this.sideName(this._engine.side)} ข้ามตา`, this._engine.side);
                this._engine.endTurn();
                this.clearSelection();
                this.updateHash();
            } else if (order.surrender) {
                this.withdraw(this._engine.side, "ยอมแพ้");
            } else {
                this._sequence = this.execute(order);
            }
        }

        updateHash() {
            this._hash = hashText(this._engine.stateText());
        }

        // ยอมแพ้หรือหลุดจากเกม
        withdraw(side, verb) {
            if (this._phase === "place" || this._phase === "view") {
                this._placing = null;
                this._reinforce = false;
                this._shop.hide();
                this._info.show();
            }
            this._engine.removeSide(side);
            this.addLog(`${this.sideName(side)} ${verb}`, side);
            this.refreshUnits();
            const outcome = this._engine.outcome();
            if (outcome) {
                this.showOutcome(outcome);
            } else {
                if (this._engine.side === side) this._engine.endTurn();
                this.clearSelection();
            }
            this.updateHash();
        }

        //----------------------------------------------------------- ออนไลน์

        sendArmy() {
            const army = this._engine.exportArmy(this._net.side);
            this._phase = "ready";
            this._shop.hide();
            this._shop.deactivate();
            this._info.show();
            this.refreshMarks();
            if (this._net.isHost()) this._armies[0] = army;
            else this._net.broadcast({ t: "army", army });
        }

        updateNet() {
            const net = this._net;
            if (net.gameNo !== this._gameNo) {
                this._menu.hide();
                this._menu.deactivate();
                this.restart();
                return;
            }
            if (this._phase === "over" || this._phase === "lost") return;
            if (net.error) {
                this.showLost(net.error);
            } else if (this._deploying) {
                this.updateNetDeploy();
            } else if (!this._sequence && !(this.isMyTurn() && (this._menu.active || this._shop.active))) {
                if (net.isHost()) this.updateHostBattle();
                else this.updateGuestBattle();
            }
        }

        updateNetDeploy() {
            const net = this._net;
            const msg = net.inbox.shift();
            if (!net.isHost()) {
                if (msg && msg.t === "begin") this.beginBattle(msg.armies, msg.left);
                return;
            }
            if (msg && msg.t === "army") this._armies[msg.from] = msg.army;
            if (msg && msg.t === "left") this._left.push(msg.from);
            const active = this._engine.sides.filter(side => !this._left.includes(side));
            if (active.length === 1) {
                this._shop.hide();
                this._shop.deactivate();
                this._info.show();
                this._deploying = false;
                this.showOutcome({ side: 0, reason: "left" });
            } else if (active.every(side => this._armies[side])) {
                // กองทัพที่ผิดกติกาถือว่าออกจากเกม
                const test = new WarEngine(this._engine.stage, this._players, this._field);
                const left = this._engine.sides.filter(side =>
                    !active.includes(side) || !test.importArmy(side, this._armies[side]));
                net.broadcast({ t: "begin", armies: this._armies, left });
                this.beginBattle(this._armies, left);
            }
        }

        // ทุกเครื่องสร้างสนามใหม่จากข้อมูลชุดเดียวกัน
        beginBattle(armies, left) {
            const engine = new WarEngine(this._engine.stage, this._players, this._field);
            engine.random = seededRandom(this._net.seed);
            for (const side of engine.sides) {
                if (!left.includes(side)) engine.importArmy(side, armies[side]);
            }
            for (const side of left) engine.removeSide(side);
            if (!engine.commander(engine.side)) engine.endTurn();
            this._engine = engine;
            this._deploying = false;
            this._menu.hide();
            this._menu.deactivate();
            this._shop.hide();
            this._shop.deactivate();
            this._info.show();
            this._cursor = engine.homes[this._net.side];
            this.refreshUnits();
            this.clearSelection();
            this.updateHash();
            const outcome = engine.outcome();
            if (outcome) this.showOutcome(outcome);
        }

        updateHostBattle() {
            const net = this._net;
            const leftIndex = net.inbox.findIndex(msg => msg.t === "left");
            if (leftIndex >= 0) {
                const side = net.inbox.splice(leftIndex, 1)[0].from;
                net.inbox = net.inbox.filter(msg => msg.from !== side);
                if (this._engine.commander(side)) {
                    net.broadcast({ t: "left", side });
                    this.withdraw(side, "ออกจากเกม");
                }
                return;
            }
            const msg = net.inbox.shift();
            if (!msg || msg.t !== "order") return;
            const order = msg.from === this._engine.side ? this._engine.decodeOrder(msg.order) : null;
            if (order) {
                this.sequenceOrder(order);
            } else {
                const link = [...net.links.values()].find(l => l.side === msg.from);
                if (link) net.send(link, { t: "reject" });
            }
        }

        updateGuestBattle() {
            const msg = this._net.inbox.shift();
            if (!msg) return;
            if (msg.t === "left") {
                this.withdraw(msg.side, "ออกจากเกม");
            } else if (msg.t === "reject") {
                this._awaiting = false;
                this.clearSelection();
            } else if (msg.t === "do") {
                const order = msg.hash === this._hash ? this._engine.decodeOrder(msg.order) : null;
                if (order) this.perform(order);
                else this._net.fail("ข้อมูลเกมไม่ตรงกับคนสร้างห้อง");
            }
        }

        showLost(message) {
            this._phase = "lost";
            this._sequence = null;
            this._dice.visible = false;
            this._shop.hide();
            this._shop.deactivate();
            this._info.show();
            SoundManager.playBuzzer();
            this._menu.setup(message, [["ออกจากเกม", "exit"]], () => this.leaveBattle(), "exit");
        }

        leaveBattle() {
            if (this._net) this._net.close();
            this.popScene();
        }

        restart() {
            AudioManager.stopMe();
            const stage = STAGES[this._stageIndex];
            AudioManager.playBgm({ name: stage.bgm, volume: 70, pitch: 100, pan: 0 });
            this.setupBattle();
        }

        //----------------------------------------------------------- เล่นคำสั่ง
        // generator: แต่ละ yield คือรอ 1 เฟรม

        *wait(frames) {
            for (let i = 0; i < frames; i++) yield;
        }

        *execute(order) {
            const engine = this._engine;
            const actor = engine.side;
            const calm = !engine.forecast().active;
            this._options = [];
            this._reach = null;
            this._viewed = null;
            this.refreshMarks();
            if (order.deploy) {
                yield* this.playReinforce(order);
            } else if (order.act !== undefined) {
                const unit = engine.pendingUnit();
                if (order.act) yield* this.playOption(unit, order.act);
                engine.finishPending(unit, order.act);
            } else {
                const { unit } = order;
                const stayed = order.to === unit.pos;
                const { blocked, blast } = yield* this.animateWalk(unit, order.to);
                if (blocked) this.addLog(`${UNITS[unit.type].name}เจอศัตรูซ่อนอยู่`, actor, [actor]);
                if (blast) yield* this.animateBlast(unit, blast);
                const next = blast ? { option: null } : engine.decide(unit, order);
                if (next.ask) {
                    engine.hold(unit, stayed);
                } else {
                    if (next.option) yield* this.playOption(unit, next.option);
                    engine.finishOrder(unit);
                }
            }
            this._dice.visible = false;
            const { kind, active } = engine.forecast();
            if (active === calm) this.addLog(`${WEATHER[kind].name}${active ? "แล้ว" : "หยุดแล้ว"}`, actor);
            this.updateHash();
            const outcome = engine.outcome();
            if (outcome) {
                yield* this.wait(40);
                this.showOutcome(outcome);
                return;
            }
            this.refreshView();
            const passing = actor !== engine.side;
            if (!passing) this.clearSelection();
            // เล่นเครื่องเดียวกัน ให้เวลาดูผลก่อนปิดสนามส่งเครื่อง
            yield* this.wait(!passing ? 1 : this.isHotseat() ? 45 : 12);
            if (passing) this.clearSelection();
        }

        isHotseat() {
            return FOG && this._players > 1 && !this._net;
        }

        *playReinforce({ deploy, to }) {
            const engine = this._engine;
            const side = engine.side;
            const unit = engine.reinforce(deploy, to);
            const name = UNITS[deploy].name;
            if (unit) {
                this.addUnitSprite(unit);
                this.addLog(`${this.sideName(side)} เรียก${name}เสริม`, side, this.witnesses(unit));
            } else {
                this.addLog(`มีศัตรูซ่อนอยู่ เรียก${name}ไม่ได้`, side, [side]);
            }
            this.refreshView();
            if (unit && this.canSee(unit)) playSe("Equip1");
            yield* this.wait(30);
            engine.finishOrder(unit);
        }

        // ฝ่ายที่มองเห็นหมากตัวนี้
        witnesses(unit) {
            return this._engine.sides.filter(side => this._engine.sees(side, unit));
        }

        *playOption(unit, option) {
            const engine = this._engine;
            const { kind, target, pos } = option;
            const side = unit.side;
            const watched = this.canSee(unit);
            if (kind === "attack") {
                yield* this.animateAttack(unit, target, false);
                if (engine.canCounter(target, unit)) yield* this.animateAttack(target, unit, true);
            } else if (kind === "heal") {
                const { rolls, amount } = engine.heal(target);
                const verb = unit.type === "medic" ? "รักษา" : "ซ่อม";
                const name = UNITS[target.type].name;
                this.addLog(`${verb}${name} +${amount}`, side, this.witnesses(target));
                this.spriteOf(target).refresh();
                if (watched && this.canSee(target)) {
                    yield* this.animateDice(side, rolls, `${verb}${name}`,
                        `${rolls[0]} + 2   ฟื้น ${amount}`, pos);
                    playSe("Heal1");
                    yield* this.popup(pos, `+${amount}`, "#7dff7d");
                }
            } else if (kind === "build") {
                const bridge = engine.terrain[pos] === "r";
                engine.build(pos);
                this._tileData[3 * COLS * ROWS + pos] = bridge ? BRIDGE_TILE : PLANK_TILE;
                this.refreshTerrain();
                playSe("Hammer");
                this.addLog(bridge ? "มีการสร้างสะพาน" : "มีการปูทาง", side, engine.sides);
                yield* this.wait(30);
            } else if (kind === "bomb" || kind === "defuse") {
                if (kind === "bomb") engine.plant(unit, pos);
                else engine.defuse(pos, side);
                this.addLog(kind === "bomb" ? `วางระเบิดแล้ว -${BOMB.cost} เงิน` : "กู้ระเบิดสำเร็จ", side, [side]);
                this.refreshView();
                if (side === this.viewer()) playSe(kind === "bomb" ? "Switch2" : "Hammer");
                yield* this.wait(30);
            } else {
                const amount = engine.spyOn(unit, target);
                const victim = target.side;
                this.addLog(`ล้วงข้อมูล${this.sideName(victim)} +${amount} เงิน`, side, [side]);
                this.addLog(`ถูกสายลับขโมยเงิน ${amount}`, side, [victim]);
                this.refreshView();
                if (side === this.viewer()) {
                    playSe("Coin");
                    yield* this.popup(unit.pos, `+${amount}`, "#ffe27a");
                }
                yield* this.wait(20);
            }
        }

        // เดินให้เห็นเฉพาะช่วงที่คนดูมองเห็น
        *animateWalk(unit, to) {
            const steps = this._engine.walk(unit, to);
            const sprite = this.spriteOf(unit);
            this._unitLayer.addChild(sprite); // ให้อยู่บนสุดระหว่างเดิน
            const frames = 5;
            let before = this.canSee(unit);
            if (before && unit.pos !== to) yield* this.panTo(unit.pos);
            let heard = false;
            let step = steps.next();
            for (; !step.done; step = steps.next()) {
                const a = step.value;
                const b = unit.pos;
                const after = this.canSee(unit);
                this.refreshView();
                if (before || after) {
                    sprite.visible = true;
                    this.lookAt(b, 2);
                    if (!heard) playSe(UNITS[unit.type].cls === "person" ? "Move1" : "Machine", 60, 120);
                    heard = true;
                    for (let f = 1; f <= frames; f++) {
                        const r = f / frames;
                        sprite.x = TILE * ((a % COLS) * (1 - r) + (b % COLS) * r);
                        sprite.y = TILE * (Math.floor(a / COLS) * (1 - r) + Math.floor(b / COLS) * r);
                        yield;
                    }
                    sprite.visible = after;
                }
                sprite.place(b);
                before = after;
            }
            if (heard) yield* this.wait(6);
            return step.value;
        }

        // หมากเหยียบระเบิด เจ้าของระเบิดรู้ผลเสมอ
        *animateBlast(unit, { rolls, damage, killed, reward, owner }) {
            const engine = this._engine;
            const name = UNITS[unit.type].name;
            const aware = engine.sides.filter(side => side === owner || engine.sees(side, unit));
            this.addLog(`${name}เหยียบระเบิด -${damage}`, owner, aware);
            const sprite = this.spriteOf(unit);
            if (aware.includes(this.viewer()) || this.seesAll()) {
                sprite.visible = true;
                yield* this.panTo(unit.pos);
                playSe("Explosion2", 90);
                sprite.refresh();
                sprite.flash();
                this.refreshView();
                sprite.visible = true;
                yield* this.animateDice(owner, rolls, `ระเบิด > ${name}`,
                    `${rolls.join(" + ")}  =  ${damage}`, unit.pos);
                yield* this.popup(unit.pos, `-${damage}`, "#ffef7a");
            }
            sprite.refresh();
            if (killed) yield* this.removeKilled(unit, sprite, owner, reward, aware);
            this.refreshView();
        }

        *animateAttack(attacker, target, counter) {
            const engine = this._engine;
            const a = UNITS[attacker.type].name;
            const t = UNITS[target.type].name;
            const seesA = this.canSee(attacker);
            const seesT = this.canSee(target);
            // จดไว้ก่อนยิง เพราะถ้าเป้าหมายตายจะเสียการมองเห็นไปด้วย
            const aware = this.witnesses(target);
            const full = aware.filter(side => engine.sees(side, attacker));
            const result = engine.attack(attacker, target);
            this.addLog(`${a} > ${t} -${result.damage}`, attacker.side, full);
            this.addLog(`${t}ถูกยิงจากที่ซ่อน -${result.damage}`, target.side,
                aware.filter(side => !full.includes(side)));
            const to = this.spriteOf(target);
            if (seesT) {
                yield* this.panTo(target.pos);
                if (seesA) {
                    let formula = result.rolls.join(" + ");
                    if (result.bonus) formula += result.bonus > 0 ? ` + ${result.bonus}` : ` - ${-result.bonus}`;
                    if (result.cover) formula += ` - กำบัง ${result.cover}`;
                    yield* this.animateDice(attacker.side, result.rolls,
                        `${a} ${counter ? "ยิงสวน" : "ยิง"} ${t}`, `${formula}  =  ${result.damage}`, target.pos);
                }
                playSe(FIRE_SE[attacker.type] || "Gun1", 80);
                if (seesA) yield* this.shot(this.spriteOf(attacker), to);
                to.refresh();
                to.flash();
                yield* this.popup(target.pos, `-${result.damage}`, "#ffef7a");
            }
            to.refresh();
            if (result.killed) yield* this.removeKilled(target, to, attacker.side, result.reward, aware);
            for (const hit of result.splash) yield* this.animateSplash(attacker.side, hit);
            if (UNITS[attacker.type].suicide) {
                this._unitLayer.removeChild(this.spriteOf(attacker));
                this.addLog(`${a}ระเบิดตัวเอง`, attacker.side, full);
            }
            this.refreshView();
        }

        // แรงระเบิดที่โดนตัวรอบเป้าหมาย คนที่มองไม่เห็นตัวนั้นจะไม่รู้ว่าโดน
        *animateSplash(by, { target, damage, killed, reward }) {
            const sprite = this.spriteOf(target);
            if (!sprite) return;
            const shown = sprite.visible;
            const aware = this._engine.sides.filter(side => side === target.side ||
                this._engine.sees(side, target));
            this.addLog(`โดนระเบิด ${UNITS[target.type].name} -${damage}`, by, aware);
            sprite.refresh();
            if (shown) {
                playSe("Explosion1", 60);
                sprite.flash();
                yield* this.popup(target.pos, `-${damage}`, "#ffb05a");
            }
            if (killed) yield* this.removeKilled(target, sprite, by, reward, aware);
        }

        *removeKilled(unit, sprite, by, reward, aware) {
            const { name, cls } = UNITS[unit.type];
            if (aware.includes(this.viewer()) || this.seesAll()) {
                playSe(cls === "person" ? "Collapse1" : "Explosion3", 80);
                for (let i = 0; i < 20; i++) {
                    sprite.opacity -= 13;
                    yield;
                }
            }
            this._unitLayer.removeChild(sprite);
            this.addLog(`${name}ถูกกำจัด`, by, aware);
            if (reward) this.addLog(`ได้เงินรางวัล ${reward}`, by, [by]);
            if (unit.type === "commander" && this._engine.sides.length > 2) {
                this.refreshUnits();
                this.addLog(`${this.sideName(unit.side)} ออกจากสนาม`, unit.side, this._engine.sides);
            }
        }

        *shot(from, to) {
            const bullet = new Sprite(new Bitmap(12, 12));
            bullet.bitmap.drawCircle(6, 6, 6, "#ff8a1f");
            bullet.bitmap.drawCircle(6, 6, 3, "#fff6c0");
            this._effects.addChild(bullet);
            const n = 9;
            for (let i = 0; i <= n; i++) {
                bullet.x = from.x + (to.x - from.x) * i / n + 18;
                bullet.y = from.y + (to.y - from.y) * i / n + 14;
                yield;
            }
            this._effects.removeChild(bullet);
        }

        *popup(pos, text, color) {
            const sprite = new Sprite(new Bitmap(96, 40));
            sprite.bitmap.fontSize = 30;
            sprite.bitmap.outlineWidth = 6;
            sprite.bitmap.outlineColor = "#000000";
            sprite.bitmap.textColor = color;
            sprite.bitmap.drawText(text, 0, 0, 96, 40, "center");
            sprite.x = (pos % COLS) * TILE - 24;
            const y = Math.max(16, Math.floor(pos / COLS) * TILE);
            this._effects.addChild(sprite);
            for (let i = 0; i < 32; i++) {
                sprite.y = y - Math.min(i, 16);
                yield;
            }
            this._effects.removeChild(sprite);
        }

        *animateDice(side, rolls, title, formula, pos) {
            const b = this._dice.bitmap;
            const size = 40;
            const left = (300 - rolls.length * (size + 8) + 8) / 2;
            const draw = (values, text) => {
                b.clear();
                b.fillAll("rgba(12, 14, 24, 0.88)");
                b.strokeRect(1, 1, 298, 110, SIDE_COLORS[side].light);
                b.outlineWidth = 3;
                b.fontSize = 18;
                b.textColor = SIDE_COLORS[side].light;
                b.drawText(title, 6, 4, 288, 26, "center");
                values.forEach((v, i) => drawDie(b, left + i * (size + 8), 33, size, v, side));
                b.textColor = "#ffffff";
                b.drawText(text, 6, 80, 288, 26, "center");
            };
            // วางกล่องลูกเต๋าไม่ให้ทับแถวที่กำลังยิงกัน
            const y = Math.floor(pos / COLS) * TILE - this._camera.y;
            this._dice.y = y < VIEW_ROWS * TILE / 2 ? (VIEW_ROWS - 3) * TILE : 24;
            this._dice.visible = true;
            playSe("Switch2", 70, 130);
            for (let i = 0; i < 7; i++) {
                draw(rolls.map(() => rand(6) + 1), "...");
                yield* this.wait(4);
            }
            draw(rolls, formula);
            playSe("Knock", 70, 140);
            yield* this.wait(32);
        }

        // ป้ายบอกว่าถึงตาใคร (เฉพาะเมื่อเล่นหลายคน)
        *banner(side) {
            const sprite = new Sprite(new Bitmap(VIEW_COLS * TILE, 64));
            const b = sprite.bitmap;
            b.fillAll("rgba(12, 14, 24, 0.85)");
            b.fillRect(0, 0, b.width, 4, SIDE_COLORS[side].main);
            b.fillRect(0, 60, b.width, 4, SIDE_COLORS[side].main);
            b.fontSize = 30;
            b.textColor = SIDE_COLORS[side].light;
            b.drawText(`ตาของ${this.sideName(side)}`, 0, 0, b.width, 64, "center");
            sprite.y = (VIEW_ROWS * TILE - 64) / 2;
            this._board.addChild(sprite);
            yield* this.wait(36);
            this._board.removeChild(sprite);
        }

        *enemyTurn() {
            yield* this.wait(20);
            const order = this._engine.chooseOrder(this._engine.side, this._engine.stage.noise);
            if (!order) {
                this._engine.endTurn();
                return;
            }
            yield* this.execute(order);
        }

        //----------------------------------------------------------- เมนูและผล

        openMenu() {
            const deploying = this._deploying;
            const many = this._players > 1;
            const mine = this.isMyTurn();
            const items = [["เล่นต่อ", "back"]];
            if (!deploying && mine) {
                items.push([`ซื้อทหาร (เงิน ${this._engine.money[this.me()]})`, "buy", this.canReinforce()]);
                items.push(["จบตานี้", "pass"]);
            }
            if (many && !deploying && mine) items.push(["ยอมแพ้", "surrender"]);
            items.push([many || deploying ? "ออกจากการรบ" : "ยอมแพ้", "quit"]);
            this._menu.setup("เมนู", items, symbol => {
                if (symbol === "buy") {
                    this.openReinforce();
                } else if (symbol === "pass") {
                    this.submit({ pass: true });
                } else if (symbol === "surrender") {
                    this.submit({ surrender: true });
                } else if (symbol === "quit") {
                    this.leaveBattle();
                } else if (this._phase === "shop") {
                    this._shop.activate();
                }
            }, "back");
        }

        outcomeText({ side, reason }) {
            const time = reason === "time";
            if (reason === "left") return "คุณชนะ! ผู้เล่นอื่นออกจากเกม";
            if (this._players > 1) return `${this.sideName(side)} ชนะ!${time ? " (หมดเวลา)" : ""}`;
            if (time) return `${side === 0 ? "ชนะ!" : "แพ้"} หมดเวลา นับกำลังที่เหลือ`;
            return side === 0 ? "ชนะ! กำจัดผู้บัญชาการศัตรูได้" : "แพ้ ผู้บัญชาการของคุณเสียชีวิต";
        }

        showOutcome(outcome) {
            this._phase = "over";
            this._curtain = false;
            this.refreshView();
            const single = this._players === 1;
            const win = this._net ? outcome.side === this._net.side : !single || outcome.side === 0;
            AudioManager.fadeOutBgm(1);
            AudioManager.playMe({ name: win ? "Victory1" : "Defeat1", volume: 90, pitch: 100, pan: 0 });
            const stars = this._level + 1;
            if (single && win && !(ConfigManager.warStars[this._stageIndex] >= stars)) {
                ConfigManager.warStars[this._stageIndex] = stars;
                ConfigManager.save();
            }
            if (this._net) {
                this.openNetResult(outcome);
                return;
            }
            const items = [["เล่นสมรภูมินี้อีกครั้ง", "retry"], ["เลือกสมรภูมิ", "exit"]];
            this._menu.setup(this.outcomeText(outcome), win ? items.reverse() : items, symbol => {
                if (symbol === "retry") {
                    this.restart();
                } else {
                    this.popScene();
                }
            }, "exit");
        }

        // เฉพาะคนสร้างห้องที่เริ่มเกมใหม่ได้ เครื่องอื่นจะเริ่มตามเอง
        openNetResult(outcome) {
            const net = this._net;
            const items = [["ออกจากห้อง", "exit"]];
            if (net.isHost()) items.unshift(["เล่นอีกครั้งกับห้องเดิม", "again", net.isFull()]);
            this._menu.setup(this.outcomeText(outcome), items, symbol => {
                if (symbol === "again" && net.isFull()) net.startGame();
                else if (symbol === "again") this.openNetResult(outcome);
                else this.leaveBattle();
            });
        }

        //----------------------------------------------------------- อินพุต

        isCancelPressed() {
            return Input.isTriggered("cancel") || TouchInput.isCancelled() || this._cancelOrder.tryClick();
        }

        moveCursor() {
            let x = this._cursor % COLS;
            let y = Math.floor(this._cursor / COLS);
            if (Input.isRepeated("left")) x--;
            if (Input.isRepeated("right")) x++;
            if (Input.isRepeated("up")) y--;
            if (Input.isRepeated("down")) y++;
            const pos = y.clamp(0, ROWS - 1) * COLS + x.clamp(0, COLS - 1);
            if (pos !== this._cursor) {
                this._cursor = pos;
                this.lookAt(pos);
                SoundManager.playCursor();
            }
            const hover = this.touchedTile();
            if (hover >= 0 && (TouchInput.isHovered() || TouchInput.isTriggered())) this._cursor = hover;
        }

        touchedTile() {
            const viewX = TouchInput.x - this._board.x;
            const viewY = TouchInput.y - this._board.y;
            if (viewX < 0 || viewY < 0 || viewX >= VIEW_COLS * TILE || viewY >= VIEW_ROWS * TILE) return -1;
            const x = Math.floor((viewX + this._camera.x) / TILE);
            const y = Math.floor((viewY + this._camera.y) / TILE);
            return x >= 0 && x < COLS && y >= 0 && y < ROWS ? y * COLS + x : -1;
        }

        // ช่องที่เพิ่งกดเลือกในเฟรมนี้ หรือ -1
        pickedTile() {
            if (Input.isTriggered("ok")) {
                this.lookAt(this._cursor);
                return this._cursor;
            }
            // นับตอนปล่อยนิ้ว เพื่อแยกการกดออกจากการลากเลื่อนสนาม
            return TouchInput.isClicked() ? this.touchedTile() : -1;
        }

        update() {
            // จำสถานะก่อนหน้า เพื่อไม่ให้ปุ่มเดียวกันมีผลสองครั้งในเฟรมเดียว
            const busy = !this._engine || this._menu.active || this._shop.active;
            super.update();
            if (!this._engine) return;
            if (this._net && this.isActive()) this.updateNet();
            this.refreshText();
            this.updateCursorSprite();
            this._board.visible = !this._shop.visible;
            this.updateCamera();
            this.updateSidePanel();
            this.updateWeather();
            if (!this.isActive()) return;
            if (this._shop.active && this._shop.currentType() && TouchInput.isClicked() &&
                this._detail.isFooterTouched()) {
                this._shop.processOk();
                return;
            }
            const paused = busy || this._menu.active || this._shop.active;
            // ระหว่างตาของคนอื่น เปิดเมนูค้างไว้ก็ต้องเล่นคำสั่งต่อ
            if (paused && this.isMyTurn() && !(this._net && this._sequence)) return;
            if (this._sequence) {
                const current = this._sequence;
                if (current.next().done && this._sequence === current) this._sequence = null;
                return;
            }
            if (["over", "lost", "waiting"].includes(this._phase)) return;
            if (this._phase === "ready") {
                if (!paused && this.isCancelPressed()) this.openMenu();
                return;
            }
            if (!this._deploying && !["place", "view"].includes(this._phase)) {
                const { side, round } = this._engine;
                if (this._engine.isAI(side)) {
                    this._sequence = this.enemyTurn();
                    return;
                }
                const key = round + "/" + side;
                if (this._players > 1 && this._bannerKey !== key) {
                    this._bannerKey = key;
                    if (!this._net && !FOG) this._eyes = side;
                    if (this.isHotseat()) this.openCurtain(side);
                    else this._sequence = this.banner(side);
                    return;
                }
            }
            if (paused) return;
            this.moveCursor();
            if (this._phase === "view") this.updateView();
            else if (this._phase === "place") this.updatePlace();
            else if (this._phase === "select") this.updateSelect();
            else if (this._phase === "move") this.updateMove();
            else if (this._phase === "option") this.updateOption();
        }

        updateCursorSprite() {
            const s = this._cursorSprite;
            s.x = (this._cursor % COLS) * TILE;
            s.y = Math.floor(this._cursor / COLS) * TILE;
            s.visible = !this._sequence && !this._shop.active &&
                !["over", "lost", "ready", "handoff"].includes(this._phase);
            s.opacity = 190 + Math.sin(Graphics.frameCount / 10) * 60;
        }

        //----------------------------------------------------------- แสดงผล

        refreshMarks() {
            const b = this._marks.bitmap;
            b.clear();
            const fill = (pos, color) => {
                b.fillRect((pos % COLS) * TILE + 2, Math.floor(pos / COLS) * TILE + 2,
                    TILE - 4, TILE - 4, color);
            };
            const engine = this._engine;
            if (["shop", "place", "view"].includes(this._phase)) {
                const tiles = this._placing ? engine.deployTiles(this._placing, this.me()) : [];
                for (const pos of tiles) fill(pos, "rgba(80, 160, 255, 0.45)");
                this.drawZoneBorder(b);
            } else if (this._phase === "option") {
                fill(this._unit.pos, "rgba(255, 255, 255, 0.45)");
                const colors = { attack: "rgba(255, 60, 50, 0.6)", heal: "rgba(70, 220, 90, 0.6)",
                    build: "rgba(255, 200, 60, 0.6)", bomb: "rgba(255, 120, 40, 0.5)",
                    defuse: "rgba(120, 230, 230, 0.6)", spy: "rgba(200, 110, 255, 0.6)" };
                for (const o of this._options) fill(o.pos, colors[o.kind]);
            } else if (this._viewed) {
                for (const pos of engine.reachable(this._viewed, this._eyes).keys()) fill(pos, "rgba(255, 150, 50, 0.45)");
            } else if (this._reach) {
                const targets = new Set();
                for (const pos of this._reach.keys()) {
                    fill(pos, "rgba(80, 160, 255, 0.5)");
                    for (const t of engine.targetsFrom(this._unit, pos)) targets.add(t.pos);
                }
                for (const pos of targets) fill(pos, "rgba(255, 60, 50, 0.6)");
            }
        }

        drawZoneBorder(b) {
            const side = this.me();
            for (let pos = 0; pos < COLS * ROWS; pos++) {
                if (!this._engine.inZone(pos, side)) continue;
                const x = (pos % COLS) * TILE;
                const y = Math.floor(pos / COLS) * TILE;
                for (const next of this._engine.neighbors(pos)) {
                    if (this._engine.inZone(next, side)) continue;
                    const d = next - pos;
                    const across = Math.abs(d) === 1;
                    b.fillRect(x + (d === 1 ? TILE - 3 : 0), y + (d === COLS ? TILE - 3 : 0),
                        across ? 3 : TILE, across ? TILE : 3, "rgba(255, 255, 255, 0.9)");
                }
            }
        }

        // บันทึกแยกของแต่ละฝ่าย สีข้อความบอกฝ่ายที่ลงมือ
        addLog(text, side, readers = this._engine.sides) {
            for (const reader of readers) {
                this._logs[reader].push([text, SIDE_TEXT[side], 16]);
                if (this._logs[reader].length > 6) this._logs[reader].shift();
            }
        }

        hintText() {
            if (this._phase === "view") {
                return this._reinforce ? "ลากสนามหรือกดแผนที่ย่อเพื่อเลื่อนดู"
                    : "ลากสนามเพื่อเลื่อนดู  กดทหารของคุณเพื่อย้ายที่";
            }
            if (this._lifted) return "กดช่องสีฟ้าเพื่อย้ายไป  กดยกเลิกเพื่อวางที่เดิม";
            if (this._phase === "shop" || this._phase === "place") {
                const type = this._placing || this._shop.currentType();
                const u = UNITS[type];
                if (this._phase === "shop" && this._notice && !u) return this._notice;
                if (!u && this._shop.currentSymbol() === "tab") return "เลือกเหล่าทัพ  (ปุ่ม Q / W สลับแท็บได้)";
                if (!u) return this._reinforce ? "กลับไปสนามรบ" : "พร้อมแล้วกดได้เลย";
                this._notice = null;
                if (this._phase === "shop") return u.note;
                return this._reinforce ? "กดช่องสีฟ้าเพื่อเรียกกำลังเสริม"
                    : "กดช่องสีฟ้าเพื่อวาง  กดตัวที่วางแล้วเพื่อคืนเงิน";
            }
            if (this._phase === "over") return "จบการรบ";
            if (this._phase === "lost") return "";
            if (this._phase === "ready") return "รอผู้เล่นอื่นวางกำลัง...";
            if (this._phase === "waiting") return "กำลังส่งคำสั่ง...";
            if (this._phase === "handoff") return "ผู้เล่นคนอื่นห้ามแอบดูนะ";
            if (this._engine.isAI(this._engine.side)) return "ศัตรูกำลังเคลื่อนไหวในหมอก...";
            if (this._sequence) return "";
            if (!this.isMyTurn()) return `รอ ${this.sideName(this._engine.side)} เดิน  (กดหมากเพื่อดูระยะ)`;
            if (this._phase === "move") return "เลือกช่องสีฟ้าเพื่อเดิน หรือกดศัตรูสีแดงเพื่อเข้าไปยิง";
            if (this._phase === "option") {
                if (this._aiming) {
                    return `กดศัตรูสีแดงเพื่อยิง  ${this._engine.stayed ? "ยกเลิก = เลือกใหม่" : "ยกเลิก = ไม่ยิง จบตัวนี้"}`;
                }
                const option = this._options.find(o => o.pos === this._cursor);
                const verbs = { heal: "รักษา / ซ่อม", build: "สร้างทาง", bomb: `วางระเบิด ${BOMB.cost} เงิน`,
                    defuse: "กู้ระเบิด", spy: "ล้วงข้อมูลและขโมยเงิน" };
                return option ? `กดเพื่อ${verbs[option.kind]}` : "เลือกช่องสีเพื่อใช้ความสามารถ หรือกดที่ตัวเองเพื่อจบตา";
            }
            return `เลือกหมากของคุณ  สั่งได้อีก ${this._engine.ordersLeft} ตัว  (ซื้อทหารนับ 1 ตัว)`;
        }

        refreshText() {
            const e = this._engine;
            if (this._detail.visible) {
                this._detail.setUnit(this._placing || this._shop.currentType(), this._shop, !!this._placing, !!this._lifted);
            }
            const me = this._curtain ? e.side : this._eyes;
            const who = this.sideName(me);
            const turn = this._deploying ? `${who} วางกำลัง`
                : this._reinforce ? `${who} เรียกกำลังเสริม`
                    : `รอบ ${Math.min(e.round, ROUND_LIMIT)}/${ROUND_LIMIT}  ตาของ${this.sideName(e.side)}`;
            const money = this._curtain || this._phase === "handoff" ? "-" : e.money[me];
            this._bar.setLines([
                [`${e.stage.name}   ${turn}   เงิน ${money}`, this._players > 1 ? SIDE_TEXT[this._deploying ? me : e.side] : 6, 20],
                [this.hintText(), 0, 17]
            ]);
            const unit = this._deploying ? null : this._unit || this.seenAt(this._cursor);
            const terrain = TERRAIN[e.terrain[this._cursor]];
            const lines = [];
            if (unit) {
                const u = UNITS[unit.type];
                const strong = Object.keys(u.vs).filter(c => u.vs[c] > 0).map(c => CLASS_NAMES[c]);
                const weak = Object.keys(u.vs).filter(c => u.vs[c] < 0).map(c => CLASS_NAMES[c]);
                lines.push([u.name, SIDE_TEXT[unit.side], 22]);
                lines.push([`พลัง ${unit.hp}/${u.hp}`]);
                lines.push([`เดิน ${e.moveOf(unit.type)}  ยิง ${e.rangeOf(unit.type, unit.pos)}  เต๋า ${u.dice}  เห็น ${e.sightOf(unit.type, unit.pos)}`, 0, 16]);
                lines.push([strong.length ? `เก่ง: ${strong.join(" ")}` : "", 3, 16]);
                lines.push([weak.length ? `อ่อน: ${weak.join(" ")}` : "", 2, 16]);
            } else {
                const t = e.terrain[this._cursor];
                const stuck = [["foot", "ทหารเดินเท้า"], ["wheel", "รถล้อ"], ["dune", "รถทะเลทราย"],
                    ["track", "รถตีนตะขาบ"], ["hover", "รถสะเทินน้ำ"]].filter(([move]) => MOVE[move][t] === undefined);
                const names = stuck.map(([, name]) => name);
                lines.push(["ช่องว่าง", 8, 22], names.length ? ["เข้าไม่ได้:", 2, 16] : [""]);
                for (let i = 0; i < 3; i++) lines.push([names.slice(i * 2, i * 2 + 2).join("  "), 0, 15]);
            }
            lines.push([`${terrain.name}  กำบัง ${terrain.def}`, 6]);
            lines.push([this.weatherText(), e.forecast().active ? 2 : 16, 16]);
            // ระหว่างวางกำลังไม่บอกจำนวน เพื่อไม่ให้คนถัดไปรู้
            for (const side of this._deploying ? [] : e.sides) {
                const count = e.units.filter(u => u.side === side && this.canSee(u)).length;
                const label = !e.commander(side) ? "แพ้แล้ว" : this._curtain ? "-"
                    : side === me || this.seesAll() ? `${count} ตัว` : `เห็น ${count} ตัว`;
                lines.push([`${this.sideName(side)}  ${label}`, SIDE_TEXT[side], 17]);
            }
            if (!this._deploying) lines.push(["บันทึกการรบ", 16]);
            if (!this._curtain && !this._deploying) lines.push(...this._logs[me]);
            this._info.setLines(lines, 22);
        }
    }

    window.OccupationWar.Scene_WarBattle = Scene_WarBattle;
    window.OccupationWar.WarNet = WarNet;
    window.OccupationWar.stageAt = stageAt;

    //=========================================================================
    // เชื่อมกับเกม

    PluginManager.registerCommand(pluginName, "open", () => Scene_WarStage.open());

    if (MAIN_GAME) {
        Window_TitleCommand.prototype.makeCommandList = function() {
            this.addCommand("เล่นกับ AI", "newGame");
            this.addCommand("เล่นหลายคน", "many");
            this.addCommand("วิธีเล่น", "help");
            this.addCommand("ตั้งค่า", "options");
        };
        Window_TitleCommand.prototype.isContinueEnabled = () => false;

        // เมนูหน้าแรกมี 4 บรรทัด
        const _commandWindowRect = Scene_Title.prototype.commandWindowRect;
        Scene_Title.prototype.commandWindowRect = function() {
            const rect = _commandWindowRect.call(this);
            const height = this.calcWindowHeight(4, true);
            rect.y -= height - rect.height;
            rect.height = height;
            return rect;
        };

        const _createCommandWindow = Scene_Title.prototype.createCommandWindow;
        Scene_Title.prototype.createCommandWindow = function() {
            _createCommandWindow.call(this);
            this._commandWindow.setHandler("many", () => {
                this._commandWindow.close();
                Scene_WarStage.open("many");
            });
            this._commandWindow.setHandler("help", () => {
                this._commandWindow.close();
                SceneManager.push(Scene_WarHelp);
            });
        };
        // เปิดจากลิงก์เชิญ (?room=รหัส) ให้เข้าห้องทันที
        let invite = new URLSearchParams(location.search).get("room");
        const _titleStart = Scene_Title.prototype.start;
        Scene_Title.prototype.start = function() {
            _titleStart.call(this);
            this.addChild(new Sprite_WarMusic(Graphics.width - 58, 10));
            const code = invite;
            invite = null;
            if (/^\d{6}$/.test(code || "")) {
                SceneManager.push(Scene_WarOnline);
                SceneManager.prepareNextScene(code);
            }
        };

        Scene_Title.prototype.commandNewGame = function() {
            this._commandWindow.close();
            Scene_WarStage.open("ai");
        };
    }
})();
