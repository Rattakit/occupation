//=============================================================================
// ChessMinigame.js
//=============================================================================
/*:
 * @target MZ
 * @plugindesc มินิเกมหมากรุกสากล / หมากรุกไทย (ศัตรูสุ่มเดิน)
 * @author Claude
 *
 * @help
 * เรียกใช้ด้วย Plugin Command "เริ่มเล่นหมากรุก"
 * ศัตรูจะสุ่มจากทุกตาที่เดินได้ถูกกติกา ด้วยโอกาสเท่ากัน
 *
 * เมื่อจบเกม ผลจะถูกเก็บในตัวแปรที่ตั้งไว้:
 *   1 = ผู้เล่นชนะ   2 = ผู้เล่นแพ้   3 = เสมอ   4 = ยอมแพ้
 *
 * การควบคุม
 *   ลูกศร + OK หรือคลิก/แตะ : เลือกหมากและช่องที่จะเดิน
 *   Cancel : ยกเลิกการเลือก / เปิดเมนูยอมแพ้
 *
 * กติกาเสมอ: อับ (ไม่มีตาเดิน), ตำแหน่งซ้ำ 3 ครั้ง, หมากไม่พอรุกจน และ
 * ไม่มีการกินหรือเดินเบี้ยต่อเนื่อง (สากล 50 ตา, ไทย 64 ตาต่อฝ่าย)
 * หมายเหตุ: หมากรุกไทยใช้กฎข้อหลังแทนการนับศักดิ์แบบเต็ม
 *
 * @param resultVariable
 * @text ตัวแปรเก็บผล
 * @type variable
 * @default 1
 *
 * @param enemyDelay
 * @text เวลาคิดของศัตรู (เฟรม)
 * @type number
 * @min 1
 * @default 40
 *
 * @param moveSe
 * @text เสียงเดินหมาก
 * @type file
 * @dir audio/se
 * @default Knock
 *
 * @param captureSe
 * @text เสียงกินหมาก
 * @type file
 * @dir audio/se
 * @default Blow1
 *
 * @command start
 * @text เริ่มเล่นหมากรุก
 *
 * @arg rule
 * @text กติกา
 * @type select
 * @option หมากรุกสากล
 * @value chess
 * @option หมากรุกไทย
 * @value makruk
 * @default chess
 *
 * @arg side
 * @text ฝ่ายของผู้เล่น
 * @type select
 * @option ขาว (เดินก่อน)
 * @value white
 * @option ดำ (เดินทีหลัง)
 * @value black
 * @option สุ่ม
 * @value random
 * @default white
 *
 * @arg enemyName
 * @text ชื่อคู่แข่ง
 * @type string
 * @default คู่แข่ง
 */

(() => {
    "use strict";

    const pluginName = "ChessMinigame";

    //-------------------------------------------------------------------------
    // กติกา (ไม่ขึ้นกับหน้าจอ)
    // กระดานคืออาร์เรย์ 64 ช่อง ช่อง 0 = a8, ช่อง 63 = h1
    // ตัวพิมพ์ใหญ่ = ขาว, ตัวพิมพ์เล็ก = ดำ
    // หมากรุกไทย: R เรือ, N ม้า, B โคน, Q เม็ด, K ขุน, P เบี้ย

    const ORTHO = [[0, -1], [0, 1], [-1, 0], [1, 0]];
    const DIAG = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const KNIGHT = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
    const START = {
        chess: "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq -",
        makruk: "rnbqkbnr/8/pppppppp/8/8/PPPPPPPP/8/RNBKQBNR w - -"
    };
    const isWhite = p => p === p.toUpperCase();

    class ChessEngine {
        constructor(rule = "chess", fen = START[rule]) {
            const [rows, turn, castle, ep] = fen.split(" ");
            this.rule = rule;
            this.board = [];
            for (const c of rows.replace(/\//g, "")) {
                if (/\d/.test(c)) {
                    for (let i = 0; i < Number(c); i++) this.board.push(null);
                } else {
                    this.board.push(c);
                }
            }
            this.white = turn === "w";
            this.castle = castle === "-" ? "" : castle;
            this.ep = ep === "-" ? -1 : "abcdefgh".indexOf(ep[0]) + (8 - Number(ep[1])) * 8;
            this.half = 0;
            this.history = {};
            this.record();
        }

        copy() {
            const e = Object.create(ChessEngine.prototype);
            Object.assign(e, this);
            e.board = this.board.slice();
            return e;
        }

        // แต่ละทิศ: [dx, dy, เดินได้ยาวหรือไม่] (ไม่รวมเบี้ย)
        rays(piece) {
            const thai = this.rule === "makruk";
            const add = (list, slide) => list.map(([x, y]) => [x, y, slide]);
            switch (piece.toUpperCase()) {
                case "N": return add(KNIGHT, false);
                case "R": return add(ORTHO, true);
                case "K": return add(ORTHO.concat(DIAG), false);
                case "B":
                    return thai
                        ? add(DIAG.concat([[0, isWhite(piece) ? -1 : 1]]), false)
                        : add(DIAG, true);
                case "Q":
                    return thai ? add(DIAG, false) : add(ORTHO.concat(DIAG), true);
            }
            return [];
        }

        attacked(square, byWhite) {
            for (let from = 0; from < 64; from++) {
                const p = this.board[from];
                if (!p || isWhite(p) !== byWhite) continue;
                const x = from % 8;
                const y = from >> 3;
                if (p.toUpperCase() === "P") {
                    const dy = byWhite ? -1 : 1;
                    if ((square >> 3) === y + dy && Math.abs((square % 8) - x) === 1) return true;
                    continue;
                }
                for (const [dx, dy, slide] of this.rays(p)) {
                    let tx = x + dx;
                    let ty = y + dy;
                    while (tx >= 0 && tx < 8 && ty >= 0 && ty < 8) {
                        const to = ty * 8 + tx;
                        if (to === square) return true;
                        if (!slide || this.board[to]) break;
                        tx += dx;
                        ty += dy;
                    }
                }
            }
            return false;
        }

        inCheck(white = this.white) {
            return this.attacked(this.board.indexOf(white ? "K" : "k"), !white);
        }

        pseudoMoves() {
            const moves = [];
            const thai = this.rule === "makruk";
            const w = this.white;
            for (let from = 0; from < 64; from++) {
                const p = this.board[from];
                if (!p || isWhite(p) !== w) continue;
                const x = from % 8;
                const y = from >> 3;
                if (p.toUpperCase() === "P") {
                    const dy = w ? -1 : 1;
                    const ty = y + dy;
                    if (ty < 0 || ty > 7) continue;
                    const push = (to, extra) => {
                        const lastRow = thai ? (w ? 2 : 5) : (w ? 0 : 7);
                        if ((to >> 3) === lastRow) {
                            for (const promo of thai ? "Q" : "QRBN") {
                                moves.push({ from, to, promo });
                            }
                        } else {
                            moves.push({ from, to, ...extra });
                        }
                    };
                    const ahead = ty * 8 + x;
                    if (!this.board[ahead]) {
                        push(ahead);
                        const two = ahead + dy * 8;
                        if (!thai && y === (w ? 6 : 1) && !this.board[two]) {
                            push(two, { double: true });
                        }
                    }
                    for (const tx of [x - 1, x + 1]) {
                        if (tx < 0 || tx > 7) continue;
                        const to = ty * 8 + tx;
                        const q = this.board[to];
                        if (q && isWhite(q) !== w) push(to);
                        else if (!q && to === this.ep) push(to, { enPassant: true });
                    }
                    continue;
                }
                for (const [dx, dy, slide] of this.rays(p)) {
                    let tx = x + dx;
                    let ty = y + dy;
                    while (tx >= 0 && tx < 8 && ty >= 0 && ty < 8) {
                        const to = ty * 8 + tx;
                        const q = this.board[to];
                        if (!q || isWhite(q) !== w) moves.push({ from, to });
                        if (!slide || q) break;
                        tx += dx;
                        ty += dy;
                    }
                }
            }
            this.addCastling(moves);
            return moves;
        }

        addCastling(moves) {
            const w = this.white;
            const king = w ? 60 : 4;
            const empty = list => list.every(s => !this.board[s]);
            const safe = list => list.every(s => !this.attacked(s, !w));
            if (this.castle.includes(w ? "K" : "k")) {
                if (empty([king + 1, king + 2]) && safe([king, king + 1, king + 2])) {
                    moves.push({ from: king, to: king + 2, castle: [king + 3, king + 1] });
                }
            }
            if (this.castle.includes(w ? "Q" : "q")) {
                if (empty([king - 1, king - 2, king - 3]) && safe([king, king - 1, king - 2])) {
                    moves.push({ from: king, to: king - 2, castle: [king - 4, king - 1] });
                }
            }
        }

        // เดินหมากโดยไม่ตรวจกติกา คืนค่าหมากที่ถูกกิน
        apply(m) {
            const b = this.board;
            const p = b[m.from];
            let captured = b[m.to];
            b[m.from] = null;
            b[m.to] = m.promo ? (this.white ? m.promo : m.promo.toLowerCase()) : p;
            if (m.enPassant) {
                const s = m.to + (this.white ? 8 : -8);
                captured = b[s];
                b[s] = null;
            }
            if (m.castle) {
                b[m.castle[1]] = b[m.castle[0]];
                b[m.castle[0]] = null;
            }
            const rights = { 60: "KQ", 63: "K", 56: "Q", 4: "kq", 7: "k", 0: "q" };
            for (const s of [m.from, m.to]) {
                for (const c of rights[s] || "") this.castle = this.castle.replace(c, "");
            }
            this.ep = m.double ? (m.from + m.to) / 2 : -1;
            this.half = captured || p.toUpperCase() === "P" ? 0 : this.half + 1;
            this.white = !this.white;
            return captured;
        }

        legalMoves() {
            return this.pseudoMoves().filter(m => {
                const e = this.copy();
                e.apply(m);
                return !e.inCheck(this.white);
            });
        }

        key() {
            // นับช่อง en passant เฉพาะเมื่อกินได้จริง
            const ep = this.ep >= 0 && this.legalMoves().some(m => m.enPassant) ? this.ep : "-";
            return [this.board.map(p => p || ".").join(""), this.white, this.castle, ep].join();
        }

        record() {
            const k = this.key();
            this.history[k] = (this.history[k] || 0) + 1;
            this.repeats = this.history[k];
        }

        play(m) {
            const captured = this.apply(m);
            this.record();
            return captured;
        }

        insufficient() {
            const rest = this.board.filter(p => p && p.toUpperCase() !== "K");
            if (rest.length === 0) return true;
            return this.rule === "chess" && rest.length === 1 && /[bn]/i.test(rest[0]);
        }

        // null = ยังไม่จบ, winner: true = ขาว, false = ดำ, null = เสมอ
        outcome() {
            if (this.legalMoves().length === 0) {
                return this.inCheck()
                    ? { winner: !this.white, reason: "รุกจน" }
                    : { winner: null, reason: "อับ ไม่มีตาเดิน" };
            }
            if (this.insufficient()) return { winner: null, reason: "หมากไม่พอรุกจน" };
            if (this.repeats >= 3) return { winner: null, reason: "ตำแหน่งซ้ำ 3 ครั้ง" };
            const limit = this.rule === "makruk" ? 64 : 50;
            if (this.half >= limit * 2) return { winner: null, reason: `${limit} ตาไม่มีการกิน` };
            return null;
        }

        randomMove() {
            const moves = this.legalMoves();
            return moves[Math.floor(Math.random() * moves.length)];
        }
    }

    window.ChessMinigame = { ChessEngine };

    //-------------------------------------------------------------------------
    // Plugin command

    const params = PluginManager.parameters(pluginName);
    const resultVariable = Number(params.resultVariable || 0);
    const enemyDelay = Number(params.enemyDelay || 40);
    const moveSe = params.moveSe || "";
    const captureSe = params.captureSe || "";
    const RESULT = { win: 1, lose: 2, draw: 3, quit: 4 };

    PluginManager.registerCommand(pluginName, "start", args => {
        const side = args.side || "white";
        SceneManager.push(Scene_Chess);
        SceneManager.prepareNextScene({
            rule: args.rule === "makruk" ? "makruk" : "chess",
            playerWhite: side === "random" ? Math.random() < 0.5 : side !== "black",
            enemyName: args.enemyName || "คู่แข่ง"
        });
    });

    const playSe = name => {
        if (name) AudioManager.playSe({ name, volume: 80, pitch: 120, pan: 0 });
    };

    //-------------------------------------------------------------------------
    // วาดตัวหมาก (พื้นที่ 100 x 100)

    const polygon = (c, points) => {
        c.beginPath();
        points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.closePath();
    };
    const circle = (c, x, y, r) => {
        c.beginPath();
        c.arc(x, y, r, 0, Math.PI * 2);
    };
    const SHAPES = {
        P(c, paint) {
            polygon(c, [[43, 44], [57, 44], [70, 80], [30, 80]]);
            paint();
            circle(c, 50, 36, 14);
            paint();
        },
        R(c, paint) {
            polygon(c, [
                [27, 20], [38, 20], [38, 29], [45, 29], [45, 20], [55, 20], [55, 29], [62, 29],
                [62, 20], [73, 20], [73, 38], [64, 45], [67, 80], [33, 80], [36, 45], [27, 38]
            ]);
            paint();
        },
        N(c, paint, line) {
            c.beginPath();
            c.moveTo(32, 80);
            c.bezierCurveTo(32, 62, 50, 58, 50, 45);
            c.bezierCurveTo(42, 51, 38, 54, 30, 58);
            c.lineTo(22, 49);
            c.bezierCurveTo(27, 40, 31, 33, 36, 27);
            c.lineTo(36, 13);
            c.lineTo(46, 21);
            c.bezierCurveTo(70, 20, 78, 46, 72, 80);
            c.closePath();
            paint();
            circle(c, 42, 33, 3);
            c.fillStyle = line;
            c.fill();
        },
        B(c, paint, line) {
            polygon(c, [[42, 54], [58, 54], [67, 80], [33, 80]]);
            paint();
            c.beginPath();
            c.moveTo(50, 17);
            c.bezierCurveTo(74, 34, 68, 56, 50, 58);
            c.bezierCurveTo(32, 56, 26, 34, 50, 17);
            paint();
            circle(c, 50, 14, 5);
            paint();
            c.beginPath();
            c.moveTo(50, 44);
            c.lineTo(58, 32);
            c.strokeStyle = line;
            c.stroke();
        },
        Q(c, paint) {
            polygon(c, [
                [22, 30], [36, 50], [37, 22], [47, 46], [50, 18], [53, 46], [63, 22], [64, 50],
                [78, 30], [68, 80], [32, 80]
            ]);
            paint();
            for (const [x, y] of [[22, 28], [37, 20], [50, 16], [63, 20], [78, 28]]) {
                circle(c, x, y, 5);
                paint();
            }
        },
        K(c, paint) {
            polygon(c, [
                [46, 6], [54, 6], [54, 13], [62, 13], [62, 21], [54, 21], [54, 34],
                [46, 34], [46, 21], [38, 21], [38, 13], [46, 13]
            ]);
            paint();
            c.beginPath();
            c.moveTo(50, 38);
            c.bezierCurveTo(60, 24, 84, 32, 77, 50);
            c.bezierCurveTo(74, 60, 68, 66, 68, 80);
            c.lineTo(32, 80);
            c.bezierCurveTo(32, 66, 26, 60, 23, 50);
            c.bezierCurveTo(16, 32, 40, 24, 50, 38);
            paint();
        }
    };

    const makePieceBitmap = (piece, size) => {
        const bitmap = new Bitmap(size, size);
        const c = bitmap.context;
        const white = isWhite(piece);
        const line = white ? "#2b2118" : "#f0e2c8";
        const paint = () => {
            c.fillStyle = white ? "#fff8e8" : "#33261f";
            c.strokeStyle = line;
            c.fill();
            c.stroke();
        };
        c.save();
        c.scale(size / 100, size / 100);
        c.lineWidth = 3.5;
        c.lineJoin = "round";
        c.lineCap = "round";
        SHAPES[piece.toUpperCase()](c, paint, line);
        polygon(c, [[24, 80], [76, 80], [80, 91], [20, 91]]);
        paint();
        c.restore();
        bitmap.baseTexture.update();
        return bitmap;
    };

    //-------------------------------------------------------------------------
    // หน้าต่าง

    class Window_ChessMenu extends Window_Command {
        makeCommandList() {
            for (const [name, symbol] of this._items || []) this.addCommand(name, symbol);
        }

        open2(title, items, onSelect, cancelSymbol) {
            this._items = items;
            this._title = title;
            const w = 380;
            const h = this.fittingHeight(items.length + 1);
            this.move((Graphics.boxWidth - w) / 2, (Graphics.boxHeight - h) / 2, w, h);
            this.createContents();
            this._handlers = {};
            for (const [, symbol] of items) {
                this.setHandler(symbol, () => this.finish(onSelect, symbol));
            }
            if (cancelSymbol) {
                this.setHandler("cancel", () => this.finish(onSelect, cancelSymbol));
            }
            this.refresh();
            this.select(0);
            this.show();
            this.activate();
        }

        finish(onSelect, symbol) {
            this.hide();
            this.deactivate();
            onSelect(symbol);
        }

        // เว้นแถวแรกไว้สำหรับหัวข้อ
        itemRect(index) {
            const rect = super.itemRect(index);
            rect.y += this.itemHeight();
            return rect;
        }

        drawAllItems() {
            if (this._title) {
                this.changeTextColor(ColorManager.systemColor());
                this.drawText(this._title, 0, 4, this.innerWidth, "center");
                this.resetTextColor();
            }
            super.drawAllItems();
        }

        itemTextAlign() {
            return "center";
        }
    }

    class Window_ChessInfo extends Window_Base {
        setLines(lines) {
            const key = JSON.stringify(lines);
            if (key === this._key) return;
            this._key = key;
            this.contents.clear();
            this.contents.fontSize = 20;
            let y = 0;
            for (const [text, color] of lines) {
                this.changeTextColor(ColorManager.textColor(color || 0));
                this.drawText(text, 0, y, this.innerWidth);
                y += 30;
            }
            this.resetTextColor();
        }
    }

    //-------------------------------------------------------------------------
    // Scene_Chess

    const NAMES = {
        chess: { P: "เบี้ย", R: "เรือ", N: "ม้า", B: "บิชอป", Q: "ควีน", K: "คิง" },
        makruk: { P: "เบี้ย", R: "เรือ", N: "ม้า", B: "โคน", Q: "เม็ด", K: "ขุน" }
    };
    const squareName = s => "abcdefgh"[s % 8] + (8 - (s >> 3));

    class Scene_Chess extends Scene_MenuBase {
        prepare(config) {
            this._config = config;
        }

        create() {
            super.create();
            this._tile = Math.floor((Math.min(Graphics.height, Graphics.width - 220) - 48) / 8);
            this._pieceBitmaps = {};
            for (const p of "PRNBQKprnbqk") {
                this._pieceBitmaps[p] = makePieceBitmap(p, this._tile);
            }
            this.createBoard();
            this.createWindows();
            this.startGame();
        }

        createBoard() {
            const size = this._tile * 8;
            this._boardLayer = new Sprite();
            this._boardLayer.x = 32;
            this._boardLayer.y = Math.floor((Graphics.height - size) / 2) - 4;
            this.addChildAt(this._boardLayer, this.getChildIndex(this._windowLayer));

            const frame = new Sprite(new Bitmap(size + 48, size + 48));
            frame.x = frame.y = -24;
            const b = frame.bitmap;
            b.fillAll("#3b2a1e");
            b.fontSize = 16;
            b.outlineWidth = 2;
            for (let i = 0; i < 8; i++) {
                const col = this._config.playerWhite ? i : 7 - i;
                const row = this._config.playerWhite ? 8 - i : i + 1;
                const pos = 24 + i * this._tile;
                b.drawText("abcdefgh"[col], pos, size + 24, this._tile, 24, "center");
                b.drawText(row, 0, pos, 24, this._tile, "center");
            }
            this._boardLayer.addChild(frame);

            this._squares = new Sprite(new Bitmap(size, size));
            this._pieceLayer = new Sprite();
            this._marks = new Sprite(new Bitmap(size, size));
            this._cursorSprite = new Sprite(new Bitmap(this._tile, this._tile));
            const t = this._tile;
            const c = this._cursorSprite.bitmap;
            c.fillAll("#ffe14d");
            c.clearRect(4, 4, t - 8, t - 8);
            this._boardLayer.addChild(this._squares);
            this._boardLayer.addChild(this._pieceLayer);
            this._boardLayer.addChild(this._marks);
            this._boardLayer.addChild(this._cursorSprite);
        }

        createWindows() {
            const x = 32 + this._tile * 8 + 24;
            const y = this.buttonAreaBottom();
            const w = Graphics.boxWidth - x;
            this._info = new Window_ChessInfo(new Rectangle(x, y, w, Graphics.boxHeight - y));
            this.addWindow(this._info);
            this._menu = new Window_ChessMenu(new Rectangle(0, 0, 380, 200));
            this._menu.backOpacity = 255;
            this._menu.hide();
            this._menu.deactivate();
            this.addWindow(this._menu);
        }

        startGame() {
            this._engine = new ChessEngine(this._config.rule);
            this._selected = -1;
            this._targets = [];
            this._last = null;
            this._lastText = "-";
            this._captured = { player: 0, enemy: 0 };
            this._outcome = null;
            this._endWait = 0;
            this._wait = enemyDelay;
            this._cursor = this._config.playerWhite ? 52 : 12;
            this._legal = this._engine.legalMoves();
            this.refresh();
        }

        // แปลงช่องกระดาน <-> ตำแหน่งบนจอ (หมุนกระดานเมื่อผู้เล่นเป็นฝ่ายดำ)
        view(square) {
            return this._config.playerWhite ? square : 63 - square;
        }

        squareX(square) {
            return (this.view(square) % 8) * this._tile;
        }

        squareY(square) {
            return (this.view(square) >> 3) * this._tile;
        }

        isPlayerTurn() {
            return this._engine.white === this._config.playerWhite;
        }

        refresh() {
            this._pieceLayer.removeChildren();
            this._moving = null;
            this._engine.board.forEach((p, s) => {
                if (!p) return;
                const sprite = new Sprite(this._pieceBitmaps[p]);
                sprite.x = this.squareX(s);
                sprite.y = this.squareY(s);
                sprite.square = s;
                this._pieceLayer.addChild(sprite);
            });
            this.refreshMarks();
            this.refreshInfo();
        }

        refreshMarks() {
            const t = this._tile;
            const squares = this._squares.bitmap;
            const thai = this._config.rule === "makruk";
            const king = this._engine.inCheck()
                ? this._engine.board.indexOf(this._engine.white ? "K" : "k")
                : -1;
            for (let s = 0; s < 64; s++) {
                const x = this.squareX(s);
                const y = this.squareY(s);
                const dark = (s % 8 + (s >> 3)) % 2 === 1;
                squares.fillRect(x, y, t, t, dark && !thai ? "#a9744f" : "#e6c79c");
                if (thai) {
                    // กระดานหมากรุกไทยเป็นสีเดียว มีเพียงเส้นตาราง
                    squares.strokeRect(x, y, t, t, "#6b4a32");
                }
                let tint = null;
                if (this._last && (s === this._last.from || s === this._last.to)) {
                    tint = "rgba(240, 220, 60, 0.45)";
                }
                if (s === king) tint = "rgba(225, 40, 40, 0.65)";
                if (s === this._selected) tint = "rgba(70, 170, 90, 0.7)";
                if (tint) squares.fillRect(x, y, t, t, tint);
            }
            const marks = this._marks.bitmap;
            marks.clear();
            for (const m of this._targets) {
                const cx = this.squareX(m.to) + t / 2;
                const cy = this.squareY(m.to) + t / 2;
                const capture = this._engine.board[m.to] || m.enPassant;
                marks.drawCircle(cx, cy, capture ? t * 0.2 : t * 0.14,
                    capture ? "rgba(215, 50, 40, 0.85)" : "rgba(50, 140, 70, 0.85)");
            }
        }

        refreshInfo() {
            const check = this._engine.inCheck() && !this._outcome;
            this._info.setLines([
                [this._config.rule === "makruk" ? "หมากรุกไทย" : "หมากรุกสากล", 6],
                [""],
                ["คู่แข่ง", 16],
                [this._config.enemyName],
                [`กินได้ ${this._captured.enemy} ตัว`],
                [""],
                [this._config.playerWhite ? "คุณ (ขาว)" : "คุณ (ดำ)", 16],
                [`กินได้ ${this._captured.player} ตัว`],
                [""],
                ["ตาล่าสุด", 16],
                [this._lastText],
                [""],
                [this._outcome ? "จบเกม" : this.isPlayerTurn() ? "ตาของคุณ" : "คู่แข่งกำลังคิด", 3],
                [check ? "รุก!" : "", 18]
            ]);
        }

        update() {
            const menuWasOpen = this._menu.active;
            super.update();
            this._cursorSprite.x = this.squareX(this._cursor);
            this._cursorSprite.y = this.squareY(this._cursor);
            this._cursorSprite.visible = this.isPlayerTurn() && !this._outcome;
            this._cursorSprite.opacity = 190 + Math.sin(Graphics.frameCount / 12) * 60;
            // ไม่ให้ปุ่มที่เพิ่งปิดเมนูไปมีผลกับกระดานในเฟรมเดียวกัน
            if (menuWasOpen || this._menu.active || !this.isActive()) return;
            if (this.updateAnimation()) return;
            if (this._outcome) {
                if (this._endWait > 0 && --this._endWait === 0) this.showResult();
                return;
            }
            if (Input.isTriggered("cancel") || TouchInput.isCancelled()) {
                this.onCancel();
            } else if (this.isPlayerTurn()) {
                this.updatePlayer();
            } else if (--this._wait <= 0) {
                this.playMove(this._engine.randomMove());
            }
        }

        updateAnimation() {
            if (!this._moving) return false;
            const done = this._moving.filter(a => {
                a.time--;
                const r = a.time / 12;
                a.sprite.x = a.x + a.dx * r;
                a.sprite.y = a.y + a.dy * r;
                return a.time <= 0;
            });
            if (done.length === this._moving.length) this._moving = null;
            return true;
        }

        updatePlayer() {
            let view = this.view(this._cursor);
            const before = view;
            if (Input.isRepeated("left") && view % 8 > 0) view--;
            if (Input.isRepeated("right") && view % 8 < 7) view++;
            if (Input.isRepeated("up") && view >= 8) view -= 8;
            if (Input.isRepeated("down") && view < 56) view += 8;
            if (view !== before) {
                this._cursor = this.view(view);
                SoundManager.playCursor();
            }
            if (Input.isTriggered("ok")) {
                this.onSquare(this._cursor);
            } else if (TouchInput.isTriggered()) {
                const x = Math.floor((TouchInput.x - this._boardLayer.x) / this._tile);
                const y = Math.floor((TouchInput.y - this._boardLayer.y) / this._tile);
                if (x >= 0 && x < 8 && y >= 0 && y < 8) {
                    this._cursor = this.view(y * 8 + x);
                    this.onSquare(this._cursor);
                }
            }
        }

        onSquare(square) {
            const moves = this._targets.filter(m => m.to === square);
            if (moves.length === 1) {
                this.playMove(moves[0]);
            } else if (moves.length > 1) {
                const items = moves.map(m => [NAMES.chess[m.promo], m.promo]);
                this._menu.open2("เลื่อนขั้นเบี้ยเป็น", items, symbol => {
                    const move = moves.find(m => m.promo === symbol);
                    if (move) this.playMove(move);
                }, "back");
            } else if (square === this._selected) {
                SoundManager.playCancel();
                this.select(-1);
            } else {
                const p = this._engine.board[square];
                if (p && isWhite(p) === this._config.playerWhite) {
                    this.select(square);
                    if (this._targets.length) SoundManager.playOk();
                    else SoundManager.playBuzzer();
                } else {
                    SoundManager.playBuzzer();
                }
            }
        }

        select(square) {
            this._selected = square;
            this._targets = this._legal.filter(m => m.from === square);
            this.refreshMarks();
        }

        onCancel() {
            SoundManager.playCancel();
            if (this._selected >= 0) {
                this.select(-1);
                return;
            }
            const items = [["เล่นต่อ", "back"], ["ยอมแพ้", "quit"]];
            this._menu.open2("หยุดเล่นหรือไม่?", items, symbol => {
                if (symbol === "quit") this.leave(RESULT.quit);
            }, "back");
        }

        playMove(m) {
            const byPlayer = this.isPlayerTurn();
            const piece = this._engine.board[m.from].toUpperCase();
            const names = NAMES[this._config.rule];
            const captured = this._engine.play(m);
            if (captured) this._captured[byPlayer ? "player" : "enemy"]++;
            playSe(captured ? captureSe : moveSe);
            this._last = m;
            this._lastText = `${names[piece]} ${squareName(m.from)} > ${squareName(m.to)}`;
            this._selected = -1;
            this._targets = [];
            this._legal = this._engine.legalMoves();
            this._wait = enemyDelay;
            this._outcome = this._engine.outcome();
            if (this._outcome) this._endWait = 45;
            this.refresh();
            this._moving = [[m.from, m.to]].concat(m.castle ? [m.castle] : []).map(([from, to]) => {
                const sprite = this._pieceLayer.children.find(s => s.square === to);
                this._pieceLayer.addChild(sprite); // ให้อยู่บนสุดระหว่างเลื่อน
                const x = sprite.x;
                const y = sprite.y;
                const dx = this.squareX(from) - x;
                const dy = this.squareY(from) - y;
                sprite.x += dx;
                sprite.y += dy;
                return { sprite, x, y, dx, dy, time: 12 };
            });
        }

        showResult() {
            const { winner, reason } = this._outcome;
            let result = RESULT.draw;
            let title = "เสมอ";
            if (winner !== null) {
                const win = winner === this._config.playerWhite;
                result = win ? RESULT.win : RESULT.lose;
                title = win ? "คุณชนะ!" : "คุณแพ้";
            }
            // บังคับให้ออก เพื่อให้อีเวนต์ได้รับผลของเกมนี้เสมอ
            this._menu.open2(`${title} (${reason})`, [["ตกลง", "exit"]], () => this.leave(result), "exit");
        }

        leave(result) {
            if (resultVariable > 0) $gameVariables.setValue(resultVariable, result);
            this.popScene();
        }
    }

    window.ChessMinigame.Scene_Chess = Scene_Chess;
})();
