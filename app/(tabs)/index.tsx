import AsyncStorage from "@react-native-async-storage/async-storage";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useEffect, useRef, useState } from "react";
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";

import { GoBoard } from "@/components/go-board";
import { ScreenContainer } from "@/components/screen-container";
import { haptic } from "@/lib/haptics";
import { BLACK, chooseAIMove, createGame, Difficulty, GoGame, passTurn, Point, Stone, tryPlaceStone, undoRound, WHITE } from "@/lib/go-engine";
import { LanConnectionStatus, LanGameClient, LanRoomState } from "@/lib/lan-game";

type PlayerColor = "black" | "white";
type GameMode = "ai" | "lan";
type LanAction = { kind: "create" } | { kind: "join"; code: string };
type Stats = { games: number; wins: number; lastResult: string | null };

const DEFAULT_STATS: Stats = { games: 0, wins: 0, lastResult: null };
const DEFAULT_LAN_SERVER = "http://192.168.1.100:3000";
const difficultyLabels: Record<Difficulty, string> = { beginner: "入门", intermediate: "进阶", master: "策略" };
const difficultyDescription: Record<Difficulty, string> = {
  beginner: "保留更多自然失误，适合练习",
  intermediate: "兼顾进攻与棋形，稳定陪练",
  master: "轻量启发式：优先吃子、连接与中心",
};

const aiStone = (playerColor: PlayerColor): Stone => (playerColor === "black" ? WHITE : BLACK);

function stoneLabel(stone: Stone) {
  return stone === BLACK ? "黑" : "白";
}

function positionLabel(point: Point | null, size: number) {
  if (!point) return "停一手";
  const column = String.fromCharCode(65 + (point.col >= 8 ? point.col + 1 : point.col));
  return `${column}${size - point.row}`;
}

export default function HomeScreen() {
  const [screen, setScreen] = useState<"home" | "game">("home");
  const [game, setGame] = useState<GoGame>(() => createGame(9));
  const [boardSize, setBoardSize] = useState(9);
  const [difficulty, setDifficulty] = useState<Difficulty>("intermediate");
  const [playerColor, setPlayerColor] = useState<PlayerColor>("black");
  const [aiThinking, setAiThinking] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [showCoordinates, setShowCoordinates] = useState(false);
  const [statusNote, setStatusNote] = useState("准备好落子");
  const [stats, setStats] = useState<Stats>(DEFAULT_STATS);
  const [gameMode, setGameMode] = useState<GameMode>("ai");
  const [showLanSetup, setShowLanSetup] = useState(false);
  const [lanServerUrl, setLanServerUrl] = useState(DEFAULT_LAN_SERVER);
  const [lanSetupMode, setLanSetupMode] = useState<"host" | "join">("host");
  const [lanRoomCode, setLanRoomCode] = useState("");
  const [lanConnection, setLanConnection] = useState<LanConnectionStatus>("idle");
  const [lanRoom, setLanRoom] = useState<LanRoomState | null>(null);
  const [lanStone, setLanStone] = useState<Stone | null>(null);
  const recordedRef = useRef(false);
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lanClientRef = useRef<LanGameClient | null>(null);
  const pendingLanActionRef = useRef<LanAction | null>(null);

  useEffect(() => {
    const loadLocalData = async () => {
      const [savedStats, savedSettings, savedLanServer] = await Promise.all([
        AsyncStorage.getItem("chuying-go-stats"),
        AsyncStorage.getItem("chuying-go-settings"),
        AsyncStorage.getItem("chuying-go-lan-server"),
      ]);
      if (savedStats) setStats(JSON.parse(savedStats));
      if (savedSettings) {
        const settings = JSON.parse(savedSettings) as { difficulty?: Difficulty; showCoordinates?: boolean };
        if (settings.difficulty) setDifficulty(settings.difficulty);
        if (typeof settings.showCoordinates === "boolean") setShowCoordinates(settings.showCoordinates);
      }
      if (savedLanServer) setLanServerUrl(savedLanServer);
    };
    loadLocalData().catch(() => undefined);
  }, []);

  useEffect(() => {
    AsyncStorage.setItem("chuying-go-settings", JSON.stringify({ difficulty, showCoordinates })).catch(() => undefined);
  }, [difficulty, showCoordinates]);

  const humanStone = playerColor === "black" ? BLACK : WHITE;
  const localStone = gameMode === "lan" ? lanStone : humanStone;
  const isHumanTurn = localStone !== null && game.currentPlayer === localStone;

  useEffect(() => {
    if (gameMode !== "ai" || screen !== "game" || game.status !== "playing" || isHumanTurn || aiTimerRef.current) return;
    setAiThinking(true);
    aiTimerRef.current = setTimeout(() => {
      const move = chooseAIMove(game, difficulty);
      setGame((current) => {
        if (move) {
          const attempt = tryPlaceStone(current, move);
          if ("game" in attempt) return attempt.game;
        }
        return passTurn(current);
      });
      setStatusNote(move ? `AI 落子于 ${positionLabel(move, game.boardSize)}` : "AI 停一手");
      aiTimerRef.current = null;
      setAiThinking(false);
    }, 520);
  }, [difficulty, game, gameMode, isHumanTurn, screen]);

  const cancelAiThinking = () => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
    aiTimerRef.current = null;
    setAiThinking(false);
  };

  useEffect(() => () => {
    if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
  }, []);

  useEffect(() => {
    if (gameMode !== "ai" || game.status !== "finished" || recordedRef.current) return;
    recordedRef.current = true;
    const result = game.result!;
    const won = result.winner === humanStone;
    const nextStats = {
      games: stats.games + 1,
      wins: stats.wins + (won ? 1 : 0),
      lastResult: won ? `胜 ${result.margin.toFixed(1)} 目` : `负 ${result.margin.toFixed(1)} 目`,
    };
    setStats(nextStats);
    AsyncStorage.setItem("chuying-go-stats", JSON.stringify(nextStats)).catch(() => undefined);
    setStatusNote(won ? "恭喜，本局获胜" : "本局结束，复盘后再来一局");
    haptic.success();
    setShowResult(true);
  }, [game.result, game.status, gameMode, humanStone, stats]);

  const leaveLanSession = () => {
    lanClientRef.current?.leave();
    lanClientRef.current = null;
    pendingLanActionRef.current = null;
    setLanRoom(null);
    setLanStone(null);
    setLanConnection("idle");
  };

  const startLanGame = (action: LanAction) => {
    const serverUrl = lanServerUrl.trim();
    const joinCode = action.kind === "join" ? action.code.trim().toUpperCase() : "";
    if (!serverUrl || (action.kind === "join" && !joinCode)) {
      setStatusNote(action.kind === "join" ? "请输入服务器地址和房间号" : "请输入局域网服务器地址");
      return;
    }

    leaveLanSession();
    recordedRef.current = false;
    pendingLanActionRef.current = action.kind === "join" ? { kind: "join", code: joinCode } : action;
    setLanConnection("connecting");
    setStatusNote("正在连接局域网服务器…");
    AsyncStorage.setItem("chuying-go-lan-server", serverUrl).catch(() => undefined);

    try {
      const client = new LanGameClient(serverUrl, {
        onConnection: (state, message) => {
          setLanConnection(state);
          if (state === "connected") {
            const pending = pendingLanActionRef.current;
            if (pending?.kind === "create") client.createRoom(boardSize as 9 | 13 | 19);
            else if (pending?.kind === "join") client.joinRoom(pending.code);
            else client.resume();
          }
          if (message) setStatusNote(message);
        },
        onAssigned: ({ room, stone }) => {
          pendingLanActionRef.current = null;
          setLanRoom(room);
          setLanStone(stone);
          setGame({ ...room.game, history: [] });
          setGameMode("lan");
          setShowLanSetup(false);
          setScreen("game");
          setStatusNote(stone === BLACK ? `已创建房间 ${room.code}，等待白方加入` : `已加入房间 ${room.code}，黑方先行`);
          haptic.success();
        },
        onRoomState: (room) => {
          setLanRoom(room);
          setGame({ ...room.game, history: [] });
          if (room.game.status === "finished") {
            setStatusNote("对局结束，双方连续停一手");
            setShowResult(true);
          } else if (!room.players.whiteConnected) {
            setStatusNote(`房间 ${room.code} 已创建，等待对手加入`);
          }
        },
        onError: (message) => {
          setStatusNote(message);
          haptic.error();
        },
      });
      lanClientRef.current = client;
      client.connect();
    } catch (error) {
      const message = error instanceof Error ? error.message : "局域网服务器地址格式不正确。";
      setLanConnection("error");
      setStatusNote(message);
    }
  };

  useEffect(() => () => lanClientRef.current?.leave(), []);

  const startGame = () => {
    leaveLanSession();
    cancelAiThinking();
    recordedRef.current = false;
    setGameMode("ai");
    setGame(createGame(boardSize));
    setStatusNote(playerColor === "black" ? "轮到你落子" : "AI 先行，请稍候");
    setShowSetup(false);
    setScreen("game");
    haptic.medium();
  };

  const onPlace = (point: Point) => {
    if (gameMode === "lan") {
      if (!lanRoom?.players.whiteConnected) {
        setStatusNote("请等待对手加入后再落子");
        return;
      }
      if (!isHumanTurn || game.status !== "playing") return;
      lanClientRef.current?.play(point);
      setStatusNote(`已发送落子 ${positionLabel(point, game.boardSize)}，等待服务器确认`);
      haptic.light();
      return;
    }
    if (!isHumanTurn || aiThinking) return;
    const attempt = tryPlaceStone(game, point);
    if ("error" in attempt) {
      const messages = { occupied: "此处已有棋子", suicide: "禁入点：该棋串没有气", ko: "打劫：不可立即还原局面", finished: "本局已经结束" };
      setStatusNote(messages[attempt.error]);
      haptic.error();
      return;
    }
    setGame(attempt.game);
    setStatusNote(attempt.captured ? `提掉 ${attempt.captured} 子` : `你落子于 ${positionLabel(point, game.boardSize)}`);
    haptic.light();
  };

  const onPass = () => {
    if (gameMode === "lan") {
      if (!lanRoom?.players.whiteConnected || !isHumanTurn || game.status !== "playing") return;
      lanClientRef.current?.pass();
      setStatusNote("已发送停一手，等待服务器确认");
      haptic.medium();
      return;
    }
    if (!isHumanTurn || aiThinking) return;
    setGame(passTurn(game));
    setStatusNote("你停一手");
    haptic.medium();
  };

  const onUndo = () => {
    if (gameMode === "lan" || game.history.length <= 1 || aiThinking) return;
    setGame(undoRound(game));
    setStatusNote("已悔回上一回合");
    haptic.light();
  };

  const leaveGame = () => {
    setShowSettings(false);
    const goHome = () => {
      if (gameMode === "lan") leaveLanSession();
      else cancelAiThinking();
      setScreen("home");
    };
    if (gameMode === "lan" || Platform.OS === "web") {
      goHome();
      return;
    }
    Alert.alert("返回首页", "本局未结束，是否返回首页？", [
      { text: "继续对局", style: "cancel" },
      { text: "返回", style: "destructive", onPress: goHome },
    ]);
  };

  if (screen === "home") {
    return (
      <ScreenContainer className="px-5" safeAreaClassName="bg-background">
        <ScrollView contentContainerStyle={styles.homeContent} showsVerticalScrollIndicator={false}>
          <View style={styles.homeHeader}>
            <View style={styles.mark}><Text style={styles.markText}>褚</Text></View>
            <View><Text style={styles.eyebrow}>静心 · 观势 · 落子</Text><Text style={styles.homeTitle}>褚嬴围棋</Text></View>
          </View>
          <View style={styles.heroCard}>
            <View style={styles.heroSeal}><Text style={styles.heroSealText}>棋</Text></View>
            <Text style={styles.heroTitle}>以一局，见万象</Text>
            <Text style={styles.heroText}>本地人机对弈，循序渐进地打磨你的棋感。</Text>
            <Pressable accessibilityRole="button" onPress={() => { setShowSetup(true); haptic.light(); }} style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}>
              <MaterialIcons name="smart-toy" color="#F7F5EF" size={22} />
              <Text style={styles.primaryButtonText}>人机对弈</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setShowLanSetup(true); haptic.light(); }} style={({ pressed }) => [styles.lanButton, pressed && styles.buttonPressed]}>
              <MaterialIcons name="lan" color="#D9AF70" size={20} />
              <Text style={styles.lanButtonText}>局域网对战</Text>
            </Pressable>
          </View>
          <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>我的棋室</Text><Text style={styles.sectionHint}>本地记录</Text></View>
          <View style={styles.statsRow}>
            <StatCard value={String(stats.games)} label="已完成" icon="grid-view" />
            <StatCard value={String(stats.wins)} label="胜局" icon="emoji-events" />
            <StatCard value={stats.lastResult ?? "—"} label="最近一局" icon="history" compact />
          </View>
          <View style={styles.tipCard}>
            <MaterialIcons name="auto-awesome" color="#B97822" size={19} />
            <View style={styles.tipCopy}><Text style={styles.tipTitle}>今日棋语</Text><Text style={styles.tipText}>先看全局，再落一子。棋形的连贯往往比局部得失更重要。</Text></View>
          </View>
        </ScrollView>
        <SetupModal visible={showSetup} boardSize={boardSize} setBoardSize={setBoardSize} difficulty={difficulty} setDifficulty={setDifficulty} playerColor={playerColor} setPlayerColor={setPlayerColor} onClose={() => setShowSetup(false)} onStart={startGame} />
        <LanSetupModal
          visible={showLanSetup}
          mode={lanSetupMode}
          serverUrl={lanServerUrl}
          roomCode={lanRoomCode}
          boardSize={boardSize}
          connection={lanConnection}
          onChangeMode={setLanSetupMode}
          onChangeServerUrl={setLanServerUrl}
          onChangeRoomCode={setLanRoomCode}
          onChangeBoardSize={setBoardSize}
          onClose={() => setShowLanSetup(false)}
          onStart={() => startLanGame(lanSetupMode === "host" ? { kind: "create" } : { kind: "join", code: lanRoomCode })}
        />
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer className="px-4" safeAreaClassName="bg-background">
      <View style={styles.gameHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回首页" onPress={leaveGame} style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}><MaterialIcons name="arrow-back-ios-new" size={19} color="#17231F" /></Pressable>
        <View style={styles.gameTitleWrap}><Text style={styles.gameTitle}>褚嬴围棋</Text><Text style={styles.gameSubTitle}>{game.boardSize} 路 · {gameMode === "lan" ? `局域网 ${lanRoom?.code ?? "连接中"}` : `${difficultyLabels[difficulty]} AI`}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="对局设置" onPress={() => { setShowSettings(true); haptic.light(); }} style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}><MaterialIcons name="settings" size={21} color="#17231F" /></Pressable>
      </View>
      <View style={styles.playerPanel}>
        <PlayerBadge name={gameMode === "lan" ? "对手" : "褚嬴 AI"} stone={gameMode === "lan" ? (lanStone === BLACK ? WHITE : BLACK) : aiStone(playerColor)} active={!isHumanTurn && game.status === "playing"} thinking={gameMode === "ai" && aiThinking} capture={(gameMode === "lan" ? lanStone === BLACK ? WHITE : BLACK : aiStone(playerColor)) === BLACK ? game.captures.black : game.captures.white} />
        <View style={styles.turnPill}><Text style={styles.turnText}>{gameMode === "lan" && !lanRoom?.players.whiteConnected ? "等待对手" : aiThinking ? "思考中" : game.status === "finished" ? "终局" : isHumanTurn ? "你的回合" : gameMode === "lan" ? "对手回合" : "AI 回合"}</Text></View>
        <PlayerBadge name="你" stone={localStone ?? humanStone} active={isHumanTurn && game.status === "playing"} capture={(localStone ?? humanStone) === BLACK ? game.captures.black : game.captures.white} right />
      </View>
              <View style={styles.boardSection}><GoBoard board={game.board} boardSize={game.boardSize} lastMove={game.lastMove} onPlace={onPlace} disabled={!isHumanTurn || aiThinking || game.status !== "playing" || (gameMode === "lan" && !lanRoom?.players.whiteConnected)} showCoordinates={showCoordinates} /></View>

      <View style={styles.statusLine}><View style={[styles.statusDot, { backgroundColor: aiThinking ? "#B97822" : "#167A67" }]} /><Text numberOfLines={1} style={styles.statusText}>{statusNote}</Text></View>
      <View style={styles.actionRow}>
        <ActionButton icon="undo" label="悔棋" onPress={onUndo} disabled={gameMode === "lan" || game.history.length <= 1 || aiThinking} />
        <ActionButton icon="pause-circle-outline" label="停一手" onPress={onPass} disabled={!isHumanTurn || aiThinking || game.status !== "playing" || (gameMode === "lan" && !lanRoom?.players.whiteConnected)} accent />
        <ActionButton icon="analytics" label="形势" onPress={() => setShowResult(true)} disabled={!game.result && game.status !== "finished"} />
      </View>
              <SettingsModal visible={showSettings} difficulty={difficulty} setDifficulty={setDifficulty} showCoordinates={showCoordinates} setShowCoordinates={setShowCoordinates} isLan={gameMode === "lan"} onClose={() => setShowSettings(false)} onLeave={leaveGame} />
        <ResultModal visible={showResult} game={game} humanStone={localStone ?? humanStone} onClose={() => setShowResult(false)} onRestart={() => { setShowResult(false); if (gameMode === "lan") leaveGame(); else startGame(); }} onHome={() => { setShowResult(false); leaveGame(); }} />

    </ScreenContainer>
  );
}

function StatCard({ value, label, icon, compact = false }: { value: string; label: string; icon: React.ComponentProps<typeof MaterialIcons>["name"]; compact?: boolean }) {
  return <View style={styles.statCard}><MaterialIcons name={icon} size={18} color="#6B746C" /><Text numberOfLines={1} style={[styles.statValue, compact && styles.statValueCompact]}>{value}</Text><Text style={styles.statLabel}>{label}</Text></View>;
}

function PlayerBadge({ name, stone, active, thinking = false, capture, right = false }: { name: string; stone: Stone; active: boolean; thinking?: boolean; capture: number; right?: boolean }) {
  return <View style={[styles.playerBadge, right && styles.playerBadgeRight]}><View style={[styles.playerStone, { backgroundColor: stone === BLACK ? "#17231F" : "#F8F5EE", borderColor: stone === BLACK ? "#17231F" : "#CBC4B7" }, active && styles.activeStone]} /> <View><Text style={styles.playerName}>{name}{thinking ? " · 思考中" : ""}</Text><Text style={styles.captureText}>提子 {capture}</Text></View></View>;
}

function ActionButton({ icon, label, onPress, disabled, accent = false }: { icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string; onPress: () => void; disabled: boolean; accent?: boolean }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.actionButton, accent && styles.actionButtonAccent, disabled && styles.actionButtonDisabled, pressed && !disabled && styles.buttonPressed]}><MaterialIcons name={icon} size={21} color={accent ? "#F7F5EF" : "#17231F"} /><Text style={[styles.actionLabel, accent && styles.actionLabelAccent]}>{label}</Text></Pressable>;
}

function SetupModal({ visible, boardSize, setBoardSize, difficulty, setDifficulty, playerColor, setPlayerColor, onClose, onStart }: { visible: boolean; boardSize: number; setBoardSize: (value: number) => void; difficulty: Difficulty; setDifficulty: (value: Difficulty) => void; playerColor: PlayerColor; setPlayerColor: (value: PlayerColor) => void; onClose: () => void; onStart: () => void }) {
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalOverlay}><Pressable style={styles.modalBackdrop} onPress={onClose} /><View style={styles.sheet}><View style={styles.sheetHandle} /><View style={styles.sheetHeader}><View><Text style={styles.sheetTitle}>新的一局</Text><Text style={styles.sheetSubtitle}>选择棋盘与对手风格</Text></View><Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}><MaterialIcons name="close" size={22} color="#17231F" /></Pressable></View><Text style={styles.fieldLabel}>棋盘大小</Text><View style={styles.optionRow}>{[9, 13, 19].map((size) => <Choice key={size} label={`${size} 路`} selected={boardSize === size} onPress={() => { setBoardSize(size); haptic.light(); }} />)}</View><Text style={styles.fieldLabel}>AI 难度</Text><View style={styles.difficultyStack}>{(Object.keys(difficultyLabels) as Difficulty[]).map((level) => <Pressable key={level} accessibilityRole="button" onPress={() => { setDifficulty(level); haptic.light(); }} style={({ pressed }) => [styles.difficultyOption, difficulty === level && styles.difficultyOptionSelected, pressed && styles.buttonPressed]}><View><Text style={styles.difficultyName}>{difficultyLabels[level]}</Text><Text style={styles.difficultyDesc}>{difficultyDescription[level]}</Text></View>{difficulty === level && <MaterialIcons name="check-circle" size={21} color="#167A67" />}</Pressable>)}</View><Text style={styles.fieldLabel}>你的执子</Text><View style={styles.optionRow}><Choice label="执黑 · 先行" selected={playerColor === "black"} onPress={() => setPlayerColor("black")} /><Choice label="执白 · 后行" selected={playerColor === "white"} onPress={() => setPlayerColor("white")} /></View><Pressable accessibilityRole="button" onPress={onStart} style={({ pressed }) => [styles.primaryButton, styles.sheetAction, pressed && styles.buttonPressed]}><Text style={styles.primaryButtonText}>落座开局</Text><MaterialIcons name="arrow-forward" color="#F7F5EF" size={20} /></Pressable></View></View></Modal>;
}

function LanSetupModal({ visible, mode, serverUrl, roomCode, boardSize, connection, onChangeMode, onChangeServerUrl, onChangeRoomCode, onChangeBoardSize, onClose, onStart }: { visible: boolean; mode: "host" | "join"; serverUrl: string; roomCode: string; boardSize: number; connection: LanConnectionStatus; onChangeMode: (value: "host" | "join") => void; onChangeServerUrl: (value: string) => void; onChangeRoomCode: (value: string) => void; onChangeBoardSize: (value: number) => void; onClose: () => void; onStart: () => void }) {
  const connecting = connection === "connecting";
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalOverlay}><Pressable style={styles.modalBackdrop} onPress={connecting ? undefined : onClose} /><View style={styles.sheet}><View style={styles.sheetHandle} /><View style={styles.sheetHeader}><View><Text style={styles.sheetTitle}>局域网对战</Text><Text style={styles.sheetSubtitle}>两台设备连接同一台局域网服务器</Text></View><Pressable accessibilityRole="button" disabled={connecting} onPress={onClose} style={styles.closeButton}><MaterialIcons name="close" size={22} color="#17231F" /></Pressable></View><Text style={styles.fieldLabel}>连接方式</Text><View style={styles.optionRow}><Choice label="创建房间（执黑）" selected={mode === "host"} onPress={() => onChangeMode("host")} /><Choice label="加入房间（执白）" selected={mode === "join"} onPress={() => onChangeMode("join")} /></View><Text style={styles.fieldLabel}>局域网服务器地址</Text><TextInput accessibilityLabel="局域网服务器地址" value={serverUrl} onChangeText={onChangeServerUrl} editable={!connecting} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="例如 http://192.168.1.20:3000" placeholderTextColor="#9A958B" style={styles.textInput} /><Text style={styles.inputHint}>在一台电脑运行服务端后，填写该电脑的局域网 IP 和端口。</Text>{mode === "host" ? <><Text style={styles.fieldLabel}>棋盘大小</Text><View style={styles.optionRow}>{[9, 13, 19].map((size) => <Choice key={size} label={`${size} 路`} selected={boardSize === size} onPress={() => onChangeBoardSize(size)} />)}</View></> : <><Text style={styles.fieldLabel}>房间号</Text><TextInput accessibilityLabel="房间号" value={roomCode} onChangeText={(value) => onChangeRoomCode(value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} editable={!connecting} autoCapitalize="characters" autoCorrect={false} placeholder="输入 6 位房间号" placeholderTextColor="#9A958B" maxLength={6} style={[styles.textInput, styles.roomCodeInput]} /></>}<Pressable accessibilityRole="button" disabled={connecting} onPress={onStart} style={({ pressed }) => [styles.primaryButton, styles.sheetAction, connecting && styles.actionButtonDisabled, pressed && !connecting && styles.buttonPressed]}><MaterialIcons name={mode === "host" ? "add-circle-outline" : "login"} color="#F7F5EF" size={20} /><Text style={styles.primaryButtonText}>{connecting ? "连接中…" : mode === "host" ? "创建局域网房间" : "加入房间"}</Text></Pressable></View></View></Modal>;
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && styles.buttonPressed]}><Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text></Pressable>;
}

function SettingsModal({ visible, difficulty, setDifficulty, showCoordinates, setShowCoordinates, isLan, onClose, onLeave }: { visible: boolean; difficulty: Difficulty; setDifficulty: (value: Difficulty) => void; showCoordinates: boolean; setShowCoordinates: (value: boolean) => void; isLan: boolean; onClose: () => void; onLeave: () => void }) {
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalOverlay}><Pressable style={styles.modalBackdrop} onPress={onClose} /><View style={styles.sheet}><View style={styles.sheetHandle} /><View style={styles.sheetHeader}><View><Text style={styles.sheetTitle}>对局设置</Text><Text style={styles.sheetSubtitle}>{isLan ? "局域网对局以服务器为准" : "变化将作用于下一手 AI"}</Text></View><Pressable accessibilityRole="button" onPress={onClose} style={styles.closeButton}><MaterialIcons name="close" size={22} color="#17231F" /></Pressable></View>{!isLan && <><Text style={styles.fieldLabel}>AI 难度</Text><View style={styles.optionRow}>{(Object.keys(difficultyLabels) as Difficulty[]).map((level) => <Choice key={level} label={difficultyLabels[level]} selected={difficulty === level} onPress={() => { setDifficulty(level); haptic.light(); }} />)}</View></>}<View style={styles.settingLine}><View><Text style={styles.settingTitle}>显示坐标</Text><Text style={styles.settingDetail}>在棋盘顶部显示列坐标</Text></View><Switch value={showCoordinates} onValueChange={(value) => { setShowCoordinates(value); haptic.light(); }} trackColor={{ false: "#DDD7CA", true: "#83C4B6" }} thumbColor={showCoordinates ? "#167A67" : "#FFFFFF"} /></View><Pressable accessibilityRole="button" onPress={onLeave} style={({ pressed }) => [styles.leaveButton, pressed && styles.buttonPressed]}><MaterialIcons name="logout" size={19} color="#B84A3D" /><Text style={styles.leaveButtonText}>{isLan ? "离开房间" : "返回首页"}</Text></Pressable></View></View></Modal>;
}

function ResultModal({ visible, game, humanStone, onClose, onRestart, onHome }: { visible: boolean; game: GoGame; humanStone: Stone; onClose: () => void; onRestart: () => void; onHome: () => void }) {
  const result = game.result;
  const won = result?.winner === humanStone;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}><View style={styles.resultOverlay}><View style={styles.resultCard}>{result ? <><View style={[styles.resultIcon, { backgroundColor: won ? "#E1F0EB" : "#F7E8E4" }]}><MaterialIcons name={won ? "emoji-events" : "flag"} color={won ? "#167A67" : "#B84A3D"} size={31} /></View><Text style={styles.resultTitle}>{won ? "本局获胜" : "本局结束"}</Text><Text style={styles.resultSummary}>{stoneLabel(result.winner)}胜 {result.margin.toFixed(1)} 目</Text><View style={styles.scoreRow}><ScoreItem color="#17231F" label="黑" value={result.black.toFixed(1)} /><View style={styles.scoreDivider} /><ScoreItem color="#F8F5EE" label="白（贴 6.5）" value={result.white.toFixed(1)} light /></View><Text style={styles.resultHint}>采用简化数子：棋子与围空合计，白方贴 6.5 目。</Text></> : <><View style={[styles.resultIcon, { backgroundColor: "#F2EEE4" }]}><MaterialIcons name="info-outline" color="#B97822" size={31} /></View><Text style={styles.resultTitle}>尚未终局</Text><Text style={styles.resultHint}>双方连续停一手后，即可进行数子并显示结果。</Text></>}<Pressable accessibilityRole="button" onPress={result ? onRestart : onClose} style={({ pressed }) => [styles.primaryButton, styles.resultPrimary, pressed && styles.buttonPressed]}><Text style={styles.primaryButtonText}>{result ? "再来一局" : "继续对局"}</Text></Pressable><Pressable accessibilityRole="button" onPress={onHome} style={({ pressed }) => [styles.resultSecondary, pressed && styles.buttonPressed]}><Text style={styles.resultSecondaryText}>返回首页</Text></Pressable></View></View></Modal>;
}

function ScoreItem({ color, label, value, light = false }: { color: string; label: string; value: string; light?: boolean }) { return <View style={styles.scoreItem}><View style={[styles.scoreStone, { backgroundColor: color, borderColor: light ? "#CBC4B7" : color }]} /><Text style={styles.scoreLabel}>{label}</Text><Text style={styles.scoreValue}>{value}</Text></View>; }

const styles = StyleSheet.create({
  homeContent: { paddingTop: 10, paddingBottom: 34, gap: 22 },
  homeHeader: { flexDirection: "row", alignItems: "center", gap: 11, marginTop: 3 },
  mark: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#17231F", alignItems: "center", justifyContent: "center" },
  markText: { color: "#D9AF70", fontSize: 22, fontWeight: "800" },
  eyebrow: { color: "#6B746C", fontSize: 12, fontWeight: "600", letterSpacing: 0.5 },
  homeTitle: { color: "#17231F", fontSize: 27, lineHeight: 34, fontWeight: "800", letterSpacing: 0.2 },
  heroCard: { backgroundColor: "#17231F", borderRadius: 28, padding: 25, minHeight: 260, overflow: "hidden", shadowColor: "#17231F", shadowOpacity: 0.19, shadowOffset: { width: 0, height: 10 }, shadowRadius: 18, elevation: 5 },
  heroSeal: { position: "absolute", right: 22, top: 23, width: 76, height: 76, borderRadius: 22, borderWidth: 1, borderColor: "rgba(217,175,112,0.55)", alignItems: "center", justifyContent: "center", transform: [{ rotate: "9deg" }] },
  heroSealText: { fontSize: 43, color: "#D9AF70", fontWeight: "700" },
  heroTitle: { color: "#F7F5EF", fontWeight: "800", fontSize: 29, lineHeight: 37, marginTop: 66 },
  heroText: { color: "#C4CEC5", fontSize: 14, lineHeight: 21, marginTop: 6, maxWidth: "75%" },
  primaryButton: { height: 51, borderRadius: 17, backgroundColor: "#167A67", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 22 },
  lanButton: { height: 45, borderRadius: 17, borderWidth: 1, borderColor: "rgba(217,175,112,0.56)", flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 10 },
  lanButtonText: { color: "#D9AF70", fontSize: 14, fontWeight: "800" },
  primaryButtonText: { color: "#F7F5EF", fontSize: 16, fontWeight: "800" },
  buttonPressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 3 },
  sectionTitle: { color: "#17231F", fontSize: 18, fontWeight: "800" },
  sectionHint: { color: "#6B746C", fontSize: 12 },
  statsRow: { flexDirection: "row", gap: 9 },
  statCard: { flex: 1, minHeight: 99, borderRadius: 18, backgroundColor: "#FFFCF5", padding: 13, borderWidth: 1, borderColor: "#E6E0D4", justifyContent: "space-between" },
  statValue: { color: "#17231F", fontSize: 24, fontWeight: "800", marginTop: 4 },
  statValueCompact: { fontSize: 16, marginTop: 8 },
  statLabel: { color: "#6B746C", fontSize: 11, fontWeight: "600" },
  tipCard: { flexDirection: "row", gap: 11, padding: 16, backgroundColor: "#F2EEE4", borderRadius: 18, alignItems: "flex-start" },
  tipCopy: { flex: 1, gap: 3 }, tipTitle: { color: "#17231F", fontSize: 13, fontWeight: "800" }, tipText: { color: "#6B746C", fontSize: 12, lineHeight: 18 },
  gameHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 5, paddingBottom: 12 },
  iconButton: { height: 39, width: 39, borderRadius: 13, backgroundColor: "#FFFCF5", borderWidth: 1, borderColor: "#E1DBCF", alignItems: "center", justifyContent: "center" }, iconPressed: { opacity: 0.65 },
  gameTitleWrap: { alignItems: "center" }, gameTitle: { color: "#17231F", fontSize: 16, fontWeight: "800" }, gameSubTitle: { color: "#6B746C", fontSize: 11, marginTop: 2 },
  playerPanel: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  playerBadge: { flexDirection: "row", alignItems: "center", gap: 8, width: "37%" }, playerBadgeRight: { justifyContent: "flex-end" },
  playerStone: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.2 }, activeStone: { borderWidth: 3, borderColor: "#167A67" },
  playerName: { color: "#17231F", fontSize: 12, fontWeight: "800" }, captureText: { color: "#6B746C", fontSize: 11, marginTop: 2 },
  turnPill: { backgroundColor: "#E1F0EB", paddingVertical: 5, paddingHorizontal: 9, borderRadius: 10 }, turnText: { color: "#167A67", fontSize: 11, fontWeight: "800" },
  boardSection: { flex: 1, justifyContent: "center", minHeight: 265 },
  statusLine: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 32, gap: 7 }, statusDot: { width: 7, height: 7, borderRadius: 4 }, statusText: { color: "#6B746C", fontSize: 12, maxWidth: "86%" },
  actionRow: { flexDirection: "row", gap: 9, paddingBottom: 12 },
  actionButton: { flex: 1, height: 58, borderRadius: 17, backgroundColor: "#FFFCF5", borderWidth: 1, borderColor: "#DDD7CA", alignItems: "center", justifyContent: "center", gap: 3 }, actionButtonAccent: { backgroundColor: "#167A67", borderColor: "#167A67" }, actionButtonDisabled: { opacity: 0.45 }, actionLabel: { color: "#17231F", fontSize: 11, fontWeight: "800" }, actionLabelAccent: { color: "#F7F5EF" },
  modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(23,35,31,0.34)" }, modalBackdrop: { ...StyleSheet.absoluteFillObject },
  sheet: { backgroundColor: "#F7F5EF", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingBottom: 30, paddingTop: 11, maxHeight: "91%" }, sheetHandle: { width: 38, height: 4, borderRadius: 3, backgroundColor: "#C9C2B6", alignSelf: "center", marginBottom: 16 },
  sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }, sheetTitle: { color: "#17231F", fontSize: 22, fontWeight: "800" }, sheetSubtitle: { color: "#6B746C", fontSize: 12, marginTop: 3 }, closeButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: "#EEE9DF", alignItems: "center", justifyContent: "center" },
  fieldLabel: { color: "#17231F", fontSize: 13, fontWeight: "800", marginBottom: 9, marginTop: 14 }, optionRow: { flexDirection: "row", gap: 8 },
  textInput: { minHeight: 48, borderRadius: 13, borderWidth: 1, borderColor: "#D9D2C5", backgroundColor: "#FFFCF5", color: "#17231F", fontSize: 14, paddingHorizontal: 13 }, inputHint: { color: "#6B746C", fontSize: 11, lineHeight: 16, marginTop: 7 }, roomCodeInput: { letterSpacing: 4, fontSize: 18, fontWeight: "800", textAlign: "center" },
  choice: { flex: 1, minHeight: 43, borderWidth: 1, borderColor: "#D9D2C5", backgroundColor: "#FFFCF5", alignItems: "center", justifyContent: "center", borderRadius: 13, paddingHorizontal: 7 }, choiceSelected: { borderColor: "#167A67", backgroundColor: "#E1F0EB" }, choiceText: { color: "#5D665E", fontSize: 12, fontWeight: "700" }, choiceTextSelected: { color: "#167A67" },
  difficultyStack: { gap: 7 }, difficultyOption: { minHeight: 57, borderRadius: 14, borderWidth: 1, borderColor: "#DDD7CA", backgroundColor: "#FFFCF5", paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }, difficultyOptionSelected: { borderColor: "#167A67", backgroundColor: "#EDF6F2" }, difficultyName: { color: "#17231F", fontSize: 14, fontWeight: "800" }, difficultyDesc: { color: "#6B746C", fontSize: 11, marginTop: 2 }, sheetAction: { marginTop: 24 },
  settingLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 17, marginTop: 10, borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#E2DCD1" }, settingTitle: { color: "#17231F", fontSize: 14, fontWeight: "800" }, settingDetail: { color: "#6B746C", fontSize: 11, marginTop: 3 }, leaveButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, height: 48, marginTop: 22, borderRadius: 15, borderWidth: 1, borderColor: "#E4BCB5", backgroundColor: "#FFF8F6" }, leaveButtonText: { color: "#B84A3D", fontSize: 14, fontWeight: "800" },
  resultOverlay: { flex: 1, backgroundColor: "rgba(23,35,31,0.45)", padding: 23, justifyContent: "center" }, resultCard: { backgroundColor: "#F7F5EF", borderRadius: 26, padding: 24, alignItems: "center" }, resultIcon: { width: 67, height: 67, borderRadius: 34, alignItems: "center", justifyContent: "center" }, resultTitle: { color: "#17231F", fontWeight: "800", fontSize: 23, marginTop: 13 }, resultSummary: { color: "#167A67", fontWeight: "800", fontSize: 15, marginTop: 4 }, scoreRow: { flexDirection: "row", width: "100%", backgroundColor: "#FFFCF5", borderRadius: 16, marginTop: 19, padding: 13, alignItems: "center", justifyContent: "space-evenly" }, scoreItem: { alignItems: "center", gap: 4, flex: 1 }, scoreStone: { width: 18, height: 18, borderRadius: 9, borderWidth: 1 }, scoreLabel: { color: "#6B746C", fontSize: 11 }, scoreValue: { color: "#17231F", fontSize: 16, fontWeight: "800" }, scoreDivider: { height: 38, width: 1, backgroundColor: "#E5DED3" }, resultHint: { textAlign: "center", color: "#6B746C", fontSize: 11, lineHeight: 16, marginTop: 16 }, resultPrimary: { width: "100%", marginTop: 21 }, resultSecondary: { height: 42, justifyContent: "center", alignItems: "center", marginTop: 5 }, resultSecondaryText: { color: "#6B746C", fontSize: 13, fontWeight: "800" },
});
