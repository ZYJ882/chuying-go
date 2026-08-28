import AsyncStorage from "@react-native-async-storage/async-storage";
import MaterialIcons from "@expo/vector-icons/MaterialIcons";
import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";

import { GoBoard } from "@/components/go-board";
import { ScreenContainer } from "@/components/screen-container";
import { type ThemeColorPalette } from "@/constants/theme";
import { useColors } from "@/hooks/use-colors";
import { haptic } from "@/lib/haptics";
import { BLACK, chooseAIMove, createGame, Difficulty, GoGame, passTurn, Point, Stone, tryPlaceStone, undoRound, WHITE } from "@/lib/go-engine";
import { LanConnectionStatus, LanGameClient, LanRoomState } from "@/lib/lan-game";
import { useThemeContext } from "@/lib/theme-provider";
import ExpoGoOnnx, { type OfflineAIDiagnostic } from "../../modules/expo-go-onnx/src";

type PlayerColor = "black" | "white";
type GameMode = "ai" | "lan";
type LanAction = { kind: "create" } | { kind: "join"; code: string };
type GuessChoice = "odd" | "even";
type Stats = { games: number; wins: number; lastResult: string | null };

const DEFAULT_STATS: Stats = { games: 0, wins: 0, lastResult: null };
const DEFAULT_LAN_SERVER = "";
const difficultyLabels: Record<Difficulty, string> = { beginner: "入门", intermediate: "进阶", master: "策略" };
const difficultyDescription: Record<Difficulty, string> = {
  beginner: "更宽松的落子选择，适合熟悉规则",
  intermediate: "兼顾进攻、连接与棋形",
  master: "优先吃子、连接、守空与中心效率",
};

const aiStone = (playerColor: PlayerColor): Stone => (playerColor === "black" ? WHITE : BLACK);
const stoneLabel = (stone: Stone) => (stone === BLACK ? "黑" : "白");

function positionLabel(point: Point | null, size: number) {
  if (!point) return "停一手";
  const column = String.fromCharCode(65 + (point.col >= 8 ? point.col + 1 : point.col));
  return `${column}${size - point.row}`;
}

function useAppStyles() {
  const colors = useColors();
  const { colorScheme, setColorScheme } = useThemeContext();
  const styles = useMemo(() => makeStyles(colors, colorScheme === "dark"), [colors, colorScheme]);
  return { colors, colorScheme, setColorScheme, styles };
}

export default function HomeScreen() {
  const { colors, colorScheme, setColorScheme, styles } = useAppStyles();
  const [screen, setScreen] = useState<"home" | "game">("home");
  const [game, setGame] = useState<GoGame>(() => createGame(9));
  const [boardSize, setBoardSize] = useState(9);
  const [difficulty, setDifficulty] = useState<Difficulty>("intermediate");
  const [playerColor, setPlayerColor] = useState<PlayerColor>("black");
  const [aiThinking, setAiThinking] = useState(false);
  const [showSetup, setShowSetup] = useState(false);
  const [showHomeSettings, setShowHomeSettings] = useState(false);
  const [showGameSettings, setShowGameSettings] = useState(false);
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
  const lanStoneRef = useRef<Stone | null>(null);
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
      if (savedStats) setStats(JSON.parse(savedStats) as Stats);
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
  const lanReady = gameMode !== "lan" || lanRoom?.phase === "playing";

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
    lanStoneRef.current = null;
    setLanConnection("idle");
  };

  const describeLanRoom = (room: LanRoomState, stone: Stone | null) => {
    if (room.phase === "waiting" && !room.players.blackConnected) return "房主已离开或离线，请返回首页后重新建房";
    if (room.phase === "waiting") return `房间 ${room.code} 已创建，等待对手加入`;
    if (room.phase === "guessing") return stone === WHITE ? "房主已握子，请猜单双决定先后手" : "对手正在猜先，猜中者执黑先行";
    if (room.phase === "playing") return stone ? `猜先完成：你执${stoneLabel(stone)}${stone === BLACK ? "，先行" : "，后行"}` : "猜先完成，正在确认执子";
    return "正在同步房间状态";
  };

  const startLanGame = (action: LanAction) => {
    const serverUrl = lanServerUrl.trim();
    const joinCode = action.kind === "join" ? lanRoomCode.trim().toUpperCase() : "";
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
          lanStoneRef.current = stone;
          setGame({ ...room.game, history: [] });
          setGameMode("lan");
          setShowLanSetup(false);
          setScreen("game");
          setStatusNote(describeLanRoom(room, stone));
          haptic.success();
        },
        onRoomState: (room) => {
          setLanRoom(room);
          setGame({ ...room.game, history: [] });
          if (room.game.status === "finished") {
            setStatusNote("对局结束，双方连续停一手");
            setShowResult(true);
          } else {
            setStatusNote(describeLanRoom(room, lanStoneRef.current));
          }
        },
        onError: (message) => {
          setLanConnection("error");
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
      if (!lanReady || !lanStone) {
        setStatusNote("请先完成猜先并确认双方执子");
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
      if (!lanReady || !lanStone || !isHumanTurn || game.status !== "playing") return;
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
    setShowGameSettings(false);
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
            <View style={styles.homeBrand}><Text style={styles.eyebrow}>静心 · 观势 · 落子</Text><Text style={styles.homeTitle}>褚嬴围棋</Text></View>
            <Pressable accessibilityRole="button" accessibilityLabel="打开设置" onPress={() => { setShowHomeSettings(true); haptic.light(); }} style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}>
              <MaterialIcons name="settings" size={21} color={colors.foreground} />
            </Pressable>
          </View>
          <View style={styles.heroCard}>
            <View style={styles.heroSeal}><Text style={styles.heroSealText}>棋</Text></View>
            <Text style={styles.heroTitle}>以一局，见万象</Text>
            <Text style={styles.heroText}>离线人机与局域网对弈，在清晰、专注的棋局中打磨棋感。</Text>
            <Pressable accessibilityRole="button" onPress={() => { setShowSetup(true); haptic.light(); }} style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]}>
              <MaterialIcons name="smart-toy" color={colors.background} size={22} />
              <Text style={styles.primaryButtonText}>人机对弈</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => { setShowLanSetup(true); haptic.light(); }} style={({ pressed }) => [styles.lanButton, pressed && styles.buttonPressed]}>
              <MaterialIcons name="lan" color={styles.lanButtonText.color as string} size={20} />
              <Text style={styles.lanButtonText}>局域网对战</Text>
            </Pressable>
          </View>
          <Pressable accessibilityRole="button" onPress={() => { setShowHomeSettings(true); haptic.light(); }} style={({ pressed }) => [styles.quickSettings, pressed && styles.buttonPressed]}>
            <View style={styles.quickSettingsIcon}><MaterialIcons name="tune" color={colors.primary} size={20} /></View>
            <View style={styles.quickSettingsCopy}><Text style={styles.quickSettingsTitle}>对弈设置</Text><Text style={styles.quickSettingsText}>AI {difficultyLabels[difficulty]} · {colorScheme === "dark" ? "深色界面" : "浅色界面"} · 围棋规则</Text></View>
            <MaterialIcons name="chevron-right" color={colors.muted} size={23} />
          </Pressable>
          <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>我的棋室</Text><Text style={styles.sectionHint}>本地记录</Text></View>
          <View style={styles.statsRow}>
            <StatCard value={String(stats.games)} label="已完成" icon="grid-view" />
            <StatCard value={String(stats.wins)} label="胜局" icon="emoji-events" />
            <StatCard value={stats.lastResult ?? "—"} label="最近一局" icon="history" compact />
          </View>
          <View style={styles.tipCard}>
            <MaterialIcons name="auto-awesome" color={colors.warning} size={19} />
            <View style={styles.tipCopy}><Text style={styles.tipTitle}>今日棋语</Text><Text style={styles.tipText}>先看全局，再落一子。棋形的连贯，往往比局部得失更重要。</Text></View>
          </View>
        </ScrollView>
        <SetupModal visible={showSetup} boardSize={boardSize} setBoardSize={setBoardSize} difficulty={difficulty} setDifficulty={setDifficulty} playerColor={playerColor} setPlayerColor={setPlayerColor} onClose={() => setShowSetup(false)} onStart={startGame} />
        <LanSetupModal visible={showLanSetup} mode={lanSetupMode} serverUrl={lanServerUrl} roomCode={lanRoomCode} boardSize={boardSize} connection={lanConnection} onChangeMode={setLanSetupMode} onChangeServerUrl={setLanServerUrl} onChangeRoomCode={setLanRoomCode} onChangeBoardSize={setBoardSize} onClose={() => setShowLanSetup(false)} onStart={() => startLanGame(lanSetupMode === "host" ? { kind: "create" } : { kind: "join", code: lanRoomCode })} />
        <HomeSettingsModal visible={showHomeSettings} difficulty={difficulty} setDifficulty={setDifficulty} showCoordinates={showCoordinates} setShowCoordinates={setShowCoordinates} colorScheme={colorScheme} setColorScheme={setColorScheme} onClose={() => setShowHomeSettings(false)} />
      </ScreenContainer>
    );
  }

  const opponentStone = gameMode === "lan" && lanStone ? (lanStone === BLACK ? WHITE : BLACK) : aiStone(playerColor);
  return (
    <ScreenContainer className="px-4" safeAreaClassName="bg-background">
      <View style={styles.gameHeader}>
        <Pressable accessibilityRole="button" accessibilityLabel="返回首页" onPress={leaveGame} style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}><MaterialIcons name="arrow-back-ios-new" size={19} color={colors.foreground} /></Pressable>
        <View style={styles.gameTitleWrap}><Text style={styles.gameTitle}>褚嬴围棋</Text><Text style={styles.gameSubTitle}>{game.boardSize} 路 · {gameMode === "lan" ? `局域网 ${lanRoom?.code ?? "连接中"}` : `${difficultyLabels[difficulty]} AI`}</Text></View>
        <Pressable accessibilityRole="button" accessibilityLabel="对局设置" onPress={() => { setShowGameSettings(true); haptic.light(); }} style={({ pressed }) => [styles.iconButton, pressed && styles.iconPressed]}><MaterialIcons name="settings" size={21} color={colors.foreground} /></Pressable>
      </View>
      <View style={styles.playerPanel}>
        <PlayerBadge name={gameMode === "lan" ? "对手" : "褚嬴 AI"} stone={opponentStone} active={lanReady && !isHumanTurn && game.status === "playing"} thinking={gameMode === "ai" && aiThinking} capture={opponentStone === BLACK ? game.captures.black : game.captures.white} />
        <View style={styles.turnPill}><Text style={styles.turnText}>{!lanReady ? "猜先中" : aiThinking ? "思考中" : game.status === "finished" ? "终局" : isHumanTurn ? "你的回合" : gameMode === "lan" ? "对手回合" : "AI 回合"}</Text></View>
        <PlayerBadge name="你" stone={localStone ?? BLACK} active={lanReady && isHumanTurn && game.status === "playing"} capture={(localStone ?? BLACK) === BLACK ? game.captures.black : game.captures.white} right />
      </View>
      {gameMode === "lan" && lanRoom && lanRoom.phase !== "playing" && <LanLobbyCard room={lanRoom} stone={lanStone} onGuess={(guess) => { lanClientRef.current?.guessFirst(guess); setStatusNote("已提交猜先，等待服务器公布结果"); haptic.medium(); }} />}
      <View style={styles.boardSection}><GoBoard board={game.board} boardSize={game.boardSize} lastMove={game.lastMove} onPlace={onPlace} disabled={!isHumanTurn || aiThinking || game.status !== "playing" || !lanReady} showCoordinates={showCoordinates} /></View>
      <View style={styles.statusLine}><View style={[styles.statusDot, { backgroundColor: aiThinking ? colors.warning : colors.primary }]} /><Text numberOfLines={1} style={styles.statusText}>{statusNote}</Text></View>
      <View style={styles.actionRow}>
        <ActionButton icon="undo" label="悔棋" onPress={onUndo} disabled={gameMode === "lan" || game.history.length <= 1 || aiThinking} />
        <ActionButton icon="pause-circle-outline" label="停一手" onPress={onPass} disabled={!isHumanTurn || aiThinking || game.status !== "playing" || !lanReady} accent />
        <ActionButton icon="analytics" label="形势" onPress={() => setShowResult(true)} disabled={!game.result && game.status !== "finished"} />
      </View>
      <GameSettingsModal visible={showGameSettings} difficulty={difficulty} setDifficulty={setDifficulty} showCoordinates={showCoordinates} setShowCoordinates={setShowCoordinates} isLan={gameMode === "lan"} onClose={() => setShowGameSettings(false)} onLeave={leaveGame} />
      <ResultModal visible={showResult} game={game} humanStone={localStone ?? humanStone} onClose={() => setShowResult(false)} onRestart={() => { setShowResult(false); if (gameMode === "lan") leaveGame(); else startGame(); }} onHome={() => { setShowResult(false); leaveGame(); }} />
    </ScreenContainer>
  );
}

function StatCard({ value, label, icon, compact = false }: { value: string; label: string; icon: React.ComponentProps<typeof MaterialIcons>["name"]; compact?: boolean }) {
  const { colors, styles } = useAppStyles();
  return <View style={styles.statCard}><MaterialIcons name={icon} size={18} color={colors.muted} /><Text numberOfLines={1} style={[styles.statValue, compact && styles.statValueCompact]}>{value}</Text><Text style={styles.statLabel}>{label}</Text></View>;
}

function PlayerBadge({ name, stone, active, thinking = false, capture, right = false }: { name: string; stone: Stone; active: boolean; thinking?: boolean; capture: number; right?: boolean }) {
  const { colors, styles } = useAppStyles();
  return <View style={[styles.playerBadge, right && styles.playerBadgeRight]}><View style={[styles.playerStone, { backgroundColor: stone === BLACK ? "#101713" : "#FFFDF7", borderColor: stone === BLACK ? "#101713" : colors.border }, active && styles.activeStone]} /><View><Text style={styles.playerName}>{name}{thinking ? " · 思考中" : ""}</Text><Text style={styles.captureText}>提子 {capture}</Text></View></View>;
}

function ActionButton({ icon, label, onPress, disabled, accent = false }: { icon: React.ComponentProps<typeof MaterialIcons>["name"]; label: string; onPress: () => void; disabled: boolean; accent?: boolean }) {
  const { colors, styles } = useAppStyles();
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.actionButton, accent && styles.actionButtonAccent, disabled && styles.actionButtonDisabled, pressed && !disabled && styles.buttonPressed]}><MaterialIcons name={icon} size={21} color={accent ? colors.background : colors.foreground} /><Text style={[styles.actionLabel, accent && styles.actionLabelAccent]}>{label}</Text></Pressable>;
}

function SetupModal({ visible, boardSize, setBoardSize, difficulty, setDifficulty, playerColor, setPlayerColor, onClose, onStart }: { visible: boolean; boardSize: number; setBoardSize: (value: number) => void; difficulty: Difficulty; setDifficulty: (value: Difficulty) => void; playerColor: PlayerColor; setPlayerColor: (value: PlayerColor) => void; onClose: () => void; onStart: () => void }) {
  const { colors, styles } = useAppStyles();
  return <Sheet visible={visible} onClose={onClose} title="新的一局" subtitle="选择棋盘、难度与执子"><Text style={styles.fieldLabel}>棋盘大小</Text><View style={styles.optionRow}>{[9, 13, 19].map((size) => <Choice key={size} label={`${size} 路`} selected={boardSize === size} onPress={() => { setBoardSize(size); haptic.light(); }} />)}</View><Text style={styles.fieldLabel}>AI 难度</Text><View style={styles.difficultyStack}>{(Object.keys(difficultyLabels) as Difficulty[]).map((level) => <Pressable key={level} accessibilityRole="button" onPress={() => { setDifficulty(level); haptic.light(); }} style={({ pressed }) => [styles.difficultyOption, difficulty === level && styles.difficultyOptionSelected, pressed && styles.buttonPressed]}><View style={styles.difficultyCopy}><Text style={styles.difficultyName}>{difficultyLabels[level]}</Text><Text style={styles.difficultyDesc}>{difficultyDescription[level]}</Text></View>{difficulty === level && <MaterialIcons name="check-circle" size={21} color={colors.primary} />}</Pressable>)}</View><Text style={styles.fieldLabel}>你的执子</Text><View style={styles.optionRow}><Choice label="执黑 · 先行" selected={playerColor === "black"} onPress={() => setPlayerColor("black")} /><Choice label="执白 · 后行" selected={playerColor === "white"} onPress={() => setPlayerColor("white")} /></View><Pressable accessibilityRole="button" onPress={onStart} style={({ pressed }) => [styles.primaryButton, styles.sheetAction, pressed && styles.buttonPressed]}><Text style={styles.primaryButtonText}>落座开局</Text><MaterialIcons name="arrow-forward" color={colors.background} size={20} /></Pressable></Sheet>;
}

function LanSetupModal({ visible, mode, serverUrl, roomCode, boardSize, connection, onChangeMode, onChangeServerUrl, onChangeRoomCode, onChangeBoardSize, onClose, onStart }: { visible: boolean; mode: "host" | "join"; serverUrl: string; roomCode: string; boardSize: number; connection: LanConnectionStatus; onChangeMode: (value: "host" | "join") => void; onChangeServerUrl: (value: string) => void; onChangeRoomCode: (value: string) => void; onChangeBoardSize: (value: number) => void; onClose: () => void; onStart: () => void }) {
  const { colors, styles } = useAppStyles();
  const connecting = connection === "connecting";
  return <Sheet visible={visible} onClose={onClose} closeDisabled={connecting} title="局域网对战" subtitle="双方连同一台电脑服务端，猜先决定黑白"><Text style={styles.fieldLabel}>连接方式</Text><View style={styles.optionRow}><Choice label="创建房间" selected={mode === "host"} onPress={() => onChangeMode("host")} /><Choice label="加入房间" selected={mode === "join"} onPress={() => onChangeMode("join")} /></View><Text style={styles.fieldLabel}>局域网服务器地址</Text><TextInput accessibilityLabel="局域网服务器地址" value={serverUrl} onChangeText={onChangeServerUrl} editable={!connecting} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="例如 192.168.1.20:3000" placeholderTextColor={colors.muted} style={styles.textInput} /><Text style={styles.inputHint}>先在一台电脑运行局域网服务端；手机与电脑须连接同一可信 Wi‑Fi。可只输入 IP:端口，系统会自动补全 http://。</Text>{mode === "host" ? <><Text style={styles.fieldLabel}>棋盘大小</Text><View style={styles.optionRow}>{[9, 13, 19].map((size) => <Choice key={size} label={`${size} 路`} selected={boardSize === size} onPress={() => onChangeBoardSize(size)} />)}</View></> : <><Text style={styles.fieldLabel}>房间号</Text><TextInput accessibilityLabel="房间号" value={roomCode} onChangeText={(value) => onChangeRoomCode(value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} editable={!connecting} autoCapitalize="characters" autoCorrect={false} placeholder="输入 6 位房间号" placeholderTextColor={colors.muted} maxLength={6} style={[styles.textInput, styles.roomCodeInput]} /></>}<Pressable accessibilityRole="button" disabled={connecting} onPress={onStart} style={({ pressed }) => [styles.primaryButton, styles.sheetAction, connecting && styles.actionButtonDisabled, pressed && !connecting && styles.buttonPressed]}><MaterialIcons name={mode === "host" ? "add-circle-outline" : "login"} color={colors.background} size={20} /><Text style={styles.primaryButtonText}>{connecting ? "连接中…" : mode === "host" ? "创建局域网房间" : "加入房间"}</Text></Pressable></Sheet>;
}

function HomeSettingsModal({ visible, difficulty, setDifficulty, showCoordinates, setShowCoordinates, colorScheme, setColorScheme, onClose }: { visible: boolean; difficulty: Difficulty; setDifficulty: (value: Difficulty) => void; showCoordinates: boolean; setShowCoordinates: (value: boolean) => void; colorScheme: "light" | "dark"; setColorScheme: (value: "light" | "dark") => void; onClose: () => void }) {
  const { colors, styles } = useAppStyles();
  const [page, setPage] = useState<"settings" | "go" | "app" | "offline">("settings");
  useEffect(() => { if (!visible) setPage("settings"); }, [visible]);
  const title = page === "go" ? "围棋规则" : page === "app" ? "软件规则" : page === "offline" ? "离线强 AI 实验" : "设置";
  const subtitle = page === "go" ? "完整规则与本应用实际计分方式" : page === "app" ? "人机与局域网对战的使用规则" : page === "offline" ? "KataGo UINT8 ONNX · 无需网络" : "难度、显示与规则说明";
  return <Sheet visible={visible} onClose={onClose} title={title} subtitle={subtitle}>{page === "settings" ? <><Text style={styles.fieldLabel}>AI 难度</Text><View style={styles.optionRow}>{(Object.keys(difficultyLabels) as Difficulty[]).map((level) => <Choice key={level} label={difficultyLabels[level]} selected={difficulty === level} onPress={() => { setDifficulty(level); haptic.light(); }} />)}</View><Text style={styles.settingCaption}>{difficultyDescription[difficulty]}</Text><View style={styles.settingLine}><View style={styles.settingCopy}><Text style={styles.settingTitle}>深色界面</Text><Text style={styles.settingDetail}>提高夜间使用时的文字、卡片与边框对比度</Text></View><Switch value={colorScheme === "dark"} onValueChange={(value) => { setColorScheme(value ? "dark" : "light"); haptic.light(); }} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.surface} /></View><View style={styles.settingLine}><View style={styles.settingCopy}><Text style={styles.settingTitle}>显示坐标</Text><Text style={styles.settingDetail}>在棋盘边缘显示列、行坐标</Text></View><Switch value={showCoordinates} onValueChange={(value) => { setShowCoordinates(value); haptic.light(); }} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.surface} /></View><Text style={styles.fieldLabel}>规则说明</Text><RuleEntry icon="rule" title="围棋规则" description="完整查看棋盘、气、提子、禁入、打劫、终局与计分" onPress={() => setPage("go")} /><RuleEntry icon="info-outline" title="软件规则" description="AI 难度、局域网服务与模拟猜先流程" onPress={() => setPage("app")} /><Text style={styles.fieldLabel}>实验功能</Text><RuleEntry icon="memory" title="离线强 AI 实验" description="加载内置 KataGo UINT8 ONNX 模型并执行离线诊断" onPress={() => setPage("offline")} /></> : page === "offline" ? <OfflineAIPage onBack={() => setPage("settings")} /> : <RulesPage page={page} onBack={() => setPage("settings")} />}</Sheet>;
}

function OfflineAIPage({ onBack }: { onBack: () => void }) {
  const { colors, styles } = useAppStyles();
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<OfflineAIDiagnostic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const runDiagnostic = async () => {
    setRunning(true);
    setError(null);
    try {
      setResult(await ExpoGoOnnx.runEmptyBoardDiagnostic());
      haptic.success();
    } catch {
      setError("模型未能完成离线推理。请确认安装的是 AI 实验包，并重新打开应用后再试。");
      haptic.error();
    } finally {
      setRunning(false);
    }
  };
  return <><View style={styles.rulesIntro}><MaterialIcons name="memory" color={colors.primary} size={22} /><Text style={styles.rulesIntroText}>此功能只在 AI 实验包中运行内置模型，不会向服务器发送棋局或请求网络。</Text></View><View style={styles.ruleCard}><Text style={styles.ruleIndex}>ON</Text><View style={styles.ruleCopy}><Text style={styles.ruleTitle}>KataGo UINT8 ONNX</Text><Text style={styles.ruleText}>模型约 71.7 MiB；本页测试 19 路空棋盘的 policy/value 前向推理。完整 MCTS 对弈仍在校准中。</Text></View></View><Pressable accessibilityRole="button" disabled={running} onPress={runDiagnostic} style={({ pressed }) => [styles.primaryButton, styles.sheetAction, running && styles.actionButtonDisabled, pressed && !running && styles.buttonPressed]}><MaterialIcons name="play-circle-outline" color={colors.background} size={20} /><Text style={styles.primaryButtonText}>{running ? "正在离线推理…" : "运行离线模型诊断"}</Text></Pressable>{result && <View style={styles.ruleCard}><Text style={styles.ruleIndex}>OK</Text><View style={styles.ruleCopy}><Text style={styles.ruleTitle}>模型已在设备本地运行</Text><Text style={styles.ruleText}>{`${result.boardSize} 路 · policy ${result.policyEntries} 项 · 前向推理 ${result.elapsedMs.toFixed(1)} ms`}</Text><Text style={styles.ruleText}>{`价值输出：${result.value.map((value) => value.toFixed(3)).join(" / ")}`}</Text></View></View>}{error && <View style={styles.lobbyCard}><MaterialIcons name="error-outline" color={colors.error} size={22} /><View style={styles.lobbyCopy}><Text style={styles.lobbyTitle}>离线诊断失败</Text><Text style={styles.lobbyText}>{error}</Text></View></View>}<Pressable accessibilityRole="button" onPress={onBack} style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}><MaterialIcons name="arrow-back" color={colors.foreground} size={19} /><Text style={styles.secondaryButtonText}>返回设置</Text></Pressable></>;
}

function GameSettingsModal({ visible, difficulty, setDifficulty, showCoordinates, setShowCoordinates, isLan, onClose, onLeave }: { visible: boolean; difficulty: Difficulty; setDifficulty: (value: Difficulty) => void; showCoordinates: boolean; setShowCoordinates: (value: boolean) => void; isLan: boolean; onClose: () => void; onLeave: () => void }) {
  const { colors, styles } = useAppStyles();
  const [showRules, setShowRules] = useState(false);
  useEffect(() => { if (!visible) setShowRules(false); }, [visible]);
  return <Sheet visible={visible} onClose={onClose} title={showRules ? "围棋规则" : "对局设置"} subtitle={showRules ? "落子前可随时查阅" : isLan ? "局域网落子由服务器权威判定" : "难度变更将从下一手 AI 开始生效"}>{showRules ? <RulesPage page="go" onBack={() => setShowRules(false)} /> : <>{!isLan && <><Text style={styles.fieldLabel}>AI 难度</Text><View style={styles.optionRow}>{(Object.keys(difficultyLabels) as Difficulty[]).map((level) => <Choice key={level} label={difficultyLabels[level]} selected={difficulty === level} onPress={() => { setDifficulty(level); haptic.light(); }} />)}</View></>}<View style={styles.settingLine}><View style={styles.settingCopy}><Text style={styles.settingTitle}>显示坐标</Text><Text style={styles.settingDetail}>在棋盘边缘显示列、行坐标</Text></View><Switch value={showCoordinates} onValueChange={(value) => { setShowCoordinates(value); haptic.light(); }} trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.surface} /></View><RuleEntry icon="rule" title="围棋规则" description="对局中随时查看完整落子与计分规则" onPress={() => setShowRules(true)} /><Pressable accessibilityRole="button" onPress={onLeave} style={({ pressed }) => [styles.leaveButton, pressed && styles.buttonPressed]}><MaterialIcons name="logout" size={19} color={colors.error} /><Text style={styles.leaveButtonText}>{isLan ? "离开房间" : "返回首页"}</Text></Pressable></>}</Sheet>;
}

type RuleSection = { title: string; icon: React.ComponentProps<typeof MaterialIcons>["name"]; items: string[] };

const DETAILED_GO_RULES: RuleSection[] = [
  { title: "一、棋盘与胜负目标", icon: "grid-on", items: ["棋子落在横线与竖线的交叉点上，不是格子内部；本应用支持 9 路、13 路和 19 路棋盘。", "黑方先行，双方轮流落子，每次只能在一个空交叉点放置一枚棋子；落下后通常不能移动。", "围棋的目标是在棋盘上形成更多自己的棋子与领地。棋子相连、围空、攻击和弃子共同构成局势。"] },
  { title: "二、气与棋串", icon: "radio-button-unchecked", items: ["一枚棋子在上、下、左、右相邻的空交叉点称为它的气；斜对角相邻不算气，也不会把棋子连成一块。", "同色棋子沿四个方向相连，就组成一个棋串。棋串共享所有相邻空点作为气，因此连接可以增加气，断开可能造成被吃。", "位于棋盘边和角上的棋子天然可用的方向更少，更容易陷入紧气或被包围的局面。"] },
  { title: "三、提子与吃子", icon: "remove-circle-outline", items: ["落子后，如果对方相邻棋串的最后一口气被堵住，该棋串立即从棋盘上移除，这叫提子或吃子。一次落子可以同时提掉多个对方棋串。", "被提掉的棋子会计入当前玩家的提子统计。提子不等于占领全部棋盘，是否值得吃子还要结合先手、厚势、眼形和全局价值判断。", "提子检查发生在落子之后；如果没有先提掉对方棋串，落子后自己的棋串没有气，就属于自杀着，不能落下。"] },
  { title: "四、合法落子与禁入点", icon: "block", items: ["有棋子的交叉点不能重复落子；越出棋盘的位置也不是合法点。", "禁入点通常指落子后自己的棋串没有气、且没有因此提掉对方棋串的空点。应用会提示“禁入点：该棋串没有气”。", "如果落子恰好提掉对方棋子，即使落子前看似没有气，也可以合法落子，因为提子后新棋串获得了气。"] },
  { title: "五、打劫规则", icon: "sync", items: ["打劫是双方围绕一个棋子的反复提取。为避免局面无限循环，刚刚提劫后，另一方不能立即下一手把棋盘还原为上一个局面。", "应用当前采用单劫判断：只禁止立即还原前一局面；实际比赛中还可能采用更严格的全局同形、超级劫或其他竞赛规则。", "遇到劫争时，通常先在别处寻找劫材，等待对手应对后再回来提劫；这属于棋战策略，不是额外按钮操作。"] },
  { title: "六、停一手与终局", icon: "pause-circle-outline", items: ["停一手表示本回合不落子，并把行棋权交给对方。停一手不是认输，也不会自动判负。", "双方连续停一手时，本应用立即结束棋局并进行数子；一方停手、另一方继续落子，则棋局仍然进行。", "本地人机模式可以使用悔棋回到上一回合；局域网模式的落子和停手由服务端统一判定，不能在本机单独悔棋。"] },
  { title: "七、终局计分与贴目", icon: "calculate", items: ["本应用使用简化中国数子：黑方得分为黑棋数量加黑方围住的空点，白方得分为白棋数量加白方围住的空点。双方都接触到的中立空点不计入任何一方。", "为补偿黑方先行优势，白方固定贴 6.5 目。白方最终分数包含这 6.5 目，比较双方分数后分高者获胜。", "当前版本在双方连续停手后直接按棋盘现状计分，不提供提子标记和死子协商编辑；因此结束前应先把明显的死棋处理清楚。"] },
  { title: "八、常用棋形术语", icon: "menu-book", items: ["打吃：对方棋串只剩一口气，下一手可能被提。", "连接：把自己的棋子或棋串连在一起，通常能共享气并增强整体。", "断点：两个棋串之间容易被对方切断的薄弱位置。", "眼：棋串内部由自己控制的空点；两个真眼通常能使棋串活棋，但眼形判断需要结合外部气和劫材。"] },
];

const APP_RULE_SECTIONS: RuleSection[] = [
  { title: "AI 对弈", icon: "smart-toy", items: ["入门、进阶、策略三个级别均在本地运行启发式 AI；难度影响候选点、搜索深度与落子倾向，不代表专业棋力等级。", "AI 回合显示“思考中”时请等待落子；AI 若找不到合适着法会停一手。"] },
  { title: "局域网对战", icon: "lan", items: ["两台手机需要连接同一可信 Wi‑Fi，并在一台电脑上运行局域网服务端；创建或加入房间时填写电脑的局域网 IP 与端口。", "房间创建后等待对手加入，落子、停手和终局由服务端权威判定；断线重连会尝试恢复原座位。"] },
  { title: "模拟猜先", icon: "casino", items: ["房主创建房间后，系统模拟握子数；加入者选择单数或双数。猜中者执黑并先行，未猜中者执白。", "猜先结果由服务端统一公布，双方看到的棋盘大小、执子和行棋顺序应保持一致。"] },
];

function RulesPage({ page, onBack }: { page: "go" | "app"; onBack: () => void }) {
  const { colors, styles } = useAppStyles();
  const sections = page === "go" ? DETAILED_GO_RULES : APP_RULE_SECTIONS;
  return <><View style={styles.rulesIntro}><MaterialIcons name={page === "go" ? "rule" : "info-outline"} color={colors.primary} size={22} /><Text style={styles.rulesIntroText}>{page === "go" ? "完整覆盖落子、气、提子、禁入、打劫、终局与本应用计分方式。" : "请在可信局域网内进行联机对战，并以服务端状态为准。"}</Text></View>{sections.map((section, sectionIndex) => <View key={section.title} style={styles.ruleSection}><View style={styles.ruleSectionHeader}><View style={styles.ruleSectionIcon}><MaterialIcons name={section.icon} color={colors.primary} size={18} /></View><Text style={styles.ruleSectionTitle}>{section.title}</Text><Text style={styles.ruleSectionIndex}>{String(sectionIndex + 1).padStart(2, "0")}</Text></View>{section.items.map((item) => <View key={item} style={styles.ruleBullet}><Text style={styles.ruleBulletMarker}>·</Text><Text style={styles.ruleBulletText}>{item}</Text></View>)}</View>)}<Pressable accessibilityRole="button" onPress={onBack} style={({ pressed }) => [styles.secondaryButton, pressed && styles.buttonPressed]}><MaterialIcons name="arrow-back" color={colors.foreground} size={19} /><Text style={styles.secondaryButtonText}>返回设置</Text></Pressable></>;
}

function RuleEntry({ icon, title, description, onPress }: { icon: React.ComponentProps<typeof MaterialIcons>["name"]; title: string; description: string; onPress: () => void }) {
  const { colors, styles } = useAppStyles();
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.ruleEntry, pressed && styles.buttonPressed]}><View style={styles.ruleEntryIcon}><MaterialIcons name={icon} color={colors.primary} size={20} /></View><View style={styles.ruleEntryCopy}><Text style={styles.ruleEntryTitle}>{title}</Text><Text style={styles.ruleEntryText}>{description}</Text></View><MaterialIcons name="chevron-right" color={colors.muted} size={22} /></Pressable>;
}

function LanLobbyCard({ room, stone, onGuess }: { room: LanRoomState; stone: Stone | null; onGuess: (choice: GuessChoice) => void }) {
  const { colors, styles } = useAppStyles();
  if (room.phase === "waiting" && !room.players.blackConnected) return <View style={styles.lobbyCard}><MaterialIcons name="wifi-off" color={colors.error} size={22} /><View style={styles.lobbyCopy}><Text style={styles.lobbyTitle}>房主已离开</Text><Text style={styles.lobbyText}>此房间无法继续，请返回首页后重新创建或加入房间。</Text></View></View>;
  if (room.phase === "waiting") return <View style={styles.lobbyCard}><MaterialIcons name="hourglass-top" color={colors.warning} size={22} /><View style={styles.lobbyCopy}><Text style={styles.lobbyTitle}>等待对手加入</Text><Text style={styles.lobbyText}>房间号 {room.code}。请将房间号和服务端地址发送给对手。</Text></View></View>;
  if (room.phase === "guessing" && !room.players.blackConnected) return <View style={styles.lobbyCard}><MaterialIcons name="wifi-off" color={colors.error} size={22} /><View style={styles.lobbyCopy}><Text style={styles.lobbyTitle}>房主已离线</Text><Text style={styles.lobbyText}>请等待房主恢复连接，或返回首页后重新建房。</Text></View></View>;
  if (room.phase === "guessing" && stone === WHITE) return <View style={styles.lobbyCard}><MaterialIcons name="casino" color={colors.primary} size={22} /><View style={styles.lobbyCopy}><Text style={styles.lobbyTitle}>模拟猜先</Text><Text style={styles.lobbyText}>房主已随机握子，请猜其中棋子的单双数；猜中者执黑先行。</Text><View style={styles.guessRow}><Pressable accessibilityRole="button" onPress={() => onGuess("odd")} style={({ pressed }) => [styles.guessButton, pressed && styles.buttonPressed]}><Text style={styles.guessButtonText}>猜单</Text></Pressable><Pressable accessibilityRole="button" onPress={() => onGuess("even")} style={({ pressed }) => [styles.guessButton, pressed && styles.buttonPressed]}><Text style={styles.guessButtonText}>猜双</Text></Pressable></View></View></View>;
  return <View style={styles.lobbyCard}><MaterialIcons name="casino" color={colors.primary} size={22} /><View style={styles.lobbyCopy}><Text style={styles.lobbyTitle}>等待对手猜先</Text><Text style={styles.lobbyText}>系统已模拟握子。对手猜单双后，服务端将公布双方执子。</Text></View></View>;
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  const { styles } = useAppStyles();
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && styles.buttonPressed]}><Text style={[styles.choiceText, selected && styles.choiceTextSelected]}>{label}</Text></Pressable>;
}

function Sheet({ visible, title, subtitle, onClose, closeDisabled = false, children }: { visible: boolean; title: string; subtitle: string; onClose: () => void; closeDisabled?: boolean; children: React.ReactNode }) {
  const { colors, styles } = useAppStyles();
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={styles.modalOverlay}><Pressable style={styles.modalBackdrop} onPress={closeDisabled ? undefined : onClose} /><View style={styles.sheet}><View style={styles.sheetHandle} /><View style={styles.sheetHeader}><View style={styles.sheetHeaderCopy}><Text style={styles.sheetTitle}>{title}</Text><Text style={styles.sheetSubtitle}>{subtitle}</Text></View><Pressable accessibilityRole="button" disabled={closeDisabled} onPress={onClose} style={styles.closeButton}><MaterialIcons name="close" size={22} color={colors.foreground} /></Pressable></View><ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.sheetScrollContent}>{children}</ScrollView></View></View></Modal>;
}

function ResultModal({ visible, game, humanStone, onClose, onRestart, onHome }: { visible: boolean; game: GoGame; humanStone: Stone; onClose: () => void; onRestart: () => void; onHome: () => void }) {
  const { colors, styles } = useAppStyles();
  const result = game.result;
  const won = result?.winner === humanStone;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}><View style={styles.resultOverlay}><View style={styles.resultCard}>{result ? <><View style={[styles.resultIcon, { backgroundColor: won ? colors.success : colors.error }]}><MaterialIcons name={won ? "emoji-events" : "flag"} color={colors.background} size={31} /></View><Text style={styles.resultTitle}>{won ? "本局获胜" : "本局结束"}</Text><Text style={styles.resultSummary}>{stoneLabel(result.winner)}胜 {result.margin.toFixed(1)} 目</Text><View style={styles.scoreRow}><ScoreItem color="#101713" label="黑" value={result.black.toFixed(1)} /><View style={styles.scoreDivider} /><ScoreItem color="#FFFDF7" label="白（贴 6.5）" value={result.white.toFixed(1)} light /></View><Text style={styles.resultHint}>采用简化数子：棋子与围空合计，白方贴 6.5 目。</Text></> : <><View style={[styles.resultIcon, { backgroundColor: colors.warning }]}><MaterialIcons name="info-outline" color={colors.background} size={31} /></View><Text style={styles.resultTitle}>尚未终局</Text><Text style={styles.resultHint}>双方连续停一手后，即可进行数子并显示结果。</Text></>}<Pressable accessibilityRole="button" onPress={result ? onRestart : onClose} style={({ pressed }) => [styles.primaryButton, styles.resultPrimary, pressed && styles.buttonPressed]}><Text style={styles.primaryButtonText}>{result ? "再来一局" : "继续对局"}</Text></Pressable><Pressable accessibilityRole="button" onPress={onHome} style={({ pressed }) => [styles.resultSecondary, pressed && styles.buttonPressed]}><Text style={styles.resultSecondaryText}>返回首页</Text></Pressable></View></View></Modal>;
}

function ScoreItem({ color, label, value, light = false }: { color: string; label: string; value: string; light?: boolean }) { const { colors, styles } = useAppStyles(); return <View style={styles.scoreItem}><View style={[styles.scoreStone, { backgroundColor: color, borderColor: light ? colors.border : color }]} /><Text style={styles.scoreLabel}>{label}</Text><Text style={styles.scoreValue}>{value}</Text></View>; }

function makeStyles(c: ThemeColorPalette, dark: boolean) {
  const hero = dark ? "#18342A" : "#17231F";
  const heroText = dark ? "#F6FBF7" : "#F7F5EF";
  const heroMuted = dark ? "#D2E2D8" : "#C4CEC5";
  const gold = dark ? "#F0C778" : "#D9AF70";
  const selectedSurface = dark ? "#1D3D31" : "#E1F0EB";
  const softSurface = dark ? "#14231D" : "#F2EEE4";
  return StyleSheet.create({
    homeContent: { paddingTop: 10, paddingBottom: 36, gap: 18 }, homeHeader: { flexDirection: "row", alignItems: "center", gap: 11, marginTop: 3 }, homeBrand: { flex: 1 }, mark: { width: 42, height: 42, borderRadius: 14, backgroundColor: hero, alignItems: "center", justifyContent: "center" }, markText: { color: gold, fontSize: 22, fontWeight: "800" }, eyebrow: { color: c.muted, fontSize: 12, fontWeight: "700", letterSpacing: 0.5 }, homeTitle: { color: c.foreground, fontSize: 27, lineHeight: 34, fontWeight: "800", letterSpacing: 0.2 }, heroCard: { backgroundColor: hero, borderRadius: 28, padding: 25, minHeight: 267, overflow: "hidden", shadowColor: "#000000", shadowOpacity: dark ? 0.35 : 0.19, shadowOffset: { width: 0, height: 10 }, shadowRadius: 18, elevation: 5 }, heroSeal: { position: "absolute", right: 22, top: 23, width: 76, height: 76, borderRadius: 22, borderWidth: 1, borderColor: `${gold}99`, alignItems: "center", justifyContent: "center", transform: [{ rotate: "9deg" }] }, heroSealText: { fontSize: 43, color: gold, fontWeight: "700" }, heroTitle: { color: heroText, fontWeight: "800", fontSize: 29, lineHeight: 37, marginTop: 66 }, heroText: { color: heroMuted, fontSize: 14, lineHeight: 21, marginTop: 6, maxWidth: "76%" }, primaryButton: { height: 51, borderRadius: 17, backgroundColor: c.primary, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 22 }, lanButton: { height: 45, borderRadius: 17, borderWidth: 1.3, borderColor: `${gold}C0`, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, marginTop: 10 }, lanButtonText: { color: gold, fontSize: 14, fontWeight: "800" }, primaryButtonText: { color: c.background, fontSize: 16, fontWeight: "800" }, buttonPressed: { opacity: 0.84, transform: [{ scale: 0.98 }] }, quickSettings: { flexDirection: "row", alignItems: "center", gap: 11, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, padding: 13, borderRadius: 18 }, quickSettingsIcon: { width: 38, height: 38, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: selectedSurface }, quickSettingsCopy: { flex: 1 }, quickSettingsTitle: { color: c.foreground, fontSize: 14, fontWeight: "800" }, quickSettingsText: { color: c.muted, fontSize: 11, marginTop: 3, lineHeight: 16 }, sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 3 }, sectionTitle: { color: c.foreground, fontSize: 18, fontWeight: "800" }, sectionHint: { color: c.muted, fontSize: 12, fontWeight: "600" }, statsRow: { flexDirection: "row", gap: 9 }, statCard: { flex: 1, minHeight: 99, borderRadius: 18, backgroundColor: c.surface, padding: 13, borderWidth: 1, borderColor: c.border, justifyContent: "space-between" }, statValue: { color: c.foreground, fontSize: 24, fontWeight: "800", marginTop: 4 }, statValueCompact: { fontSize: 16, marginTop: 8 }, statLabel: { color: c.muted, fontSize: 11, fontWeight: "700" }, tipCard: { flexDirection: "row", gap: 11, padding: 16, backgroundColor: softSurface, borderColor: c.border, borderWidth: dark ? 1 : 0, borderRadius: 18, alignItems: "flex-start" }, tipCopy: { flex: 1, gap: 3 }, tipTitle: { color: c.foreground, fontSize: 13, fontWeight: "800" }, tipText: { color: c.muted, fontSize: 12, lineHeight: 18 }, gameHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 5, paddingBottom: 12 }, iconButton: { height: 41, width: 41, borderRadius: 13, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center" }, iconPressed: { opacity: 0.65 }, gameTitleWrap: { alignItems: "center", flex: 1 }, gameTitle: { color: c.foreground, fontSize: 16, fontWeight: "800" }, gameSubTitle: { color: c.muted, fontSize: 11, marginTop: 2 }, playerPanel: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }, playerBadge: { flexDirection: "row", alignItems: "center", gap: 8, width: "37%" }, playerBadgeRight: { justifyContent: "flex-end" }, playerStone: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.2 }, activeStone: { borderWidth: 3, borderColor: c.primary }, playerName: { color: c.foreground, fontSize: 12, fontWeight: "800" }, captureText: { color: c.muted, fontSize: 11, marginTop: 2 }, turnPill: { backgroundColor: selectedSurface, paddingVertical: 5, paddingHorizontal: 9, borderRadius: 10 }, turnText: { color: c.primary, fontSize: 11, fontWeight: "800" }, lobbyCard: { flexDirection: "row", gap: 10, padding: 12, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 16, alignItems: "flex-start", marginBottom: 4 }, lobbyCopy: { flex: 1 }, lobbyTitle: { color: c.foreground, fontSize: 13, fontWeight: "800" }, lobbyText: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 3 }, guessRow: { flexDirection: "row", gap: 8, marginTop: 10 }, guessButton: { flex: 1, minHeight: 38, borderRadius: 12, borderColor: c.primary, borderWidth: 1, alignItems: "center", justifyContent: "center", backgroundColor: selectedSurface }, guessButtonText: { color: c.primary, fontSize: 13, fontWeight: "800" }, boardSection: { flex: 1, justifyContent: "center", minHeight: 265 }, statusLine: { flexDirection: "row", alignItems: "center", justifyContent: "center", height: 32, gap: 7 }, statusDot: { width: 7, height: 7, borderRadius: 4 }, statusText: { color: c.muted, fontSize: 12, maxWidth: "86%", fontWeight: "600" }, actionRow: { flexDirection: "row", gap: 9, paddingBottom: 12 }, actionButton: { flex: 1, height: 58, borderRadius: 17, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, alignItems: "center", justifyContent: "center", gap: 3 }, actionButtonAccent: { backgroundColor: c.primary, borderColor: c.primary }, actionButtonDisabled: { opacity: 0.42 }, actionLabel: { color: c.foreground, fontSize: 11, fontWeight: "800" }, actionLabelAccent: { color: c.background }, modalOverlay: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.56)" }, modalBackdrop: { ...StyleSheet.absoluteFillObject }, sheet: { backgroundColor: c.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingBottom: 26, paddingTop: 11, maxHeight: "91%", borderTopWidth: 1, borderColor: c.border }, sheetHandle: { width: 38, height: 4, borderRadius: 3, backgroundColor: c.border, alignSelf: "center", marginBottom: 16 }, sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 12 }, sheetHeaderCopy: { flex: 1 }, sheetTitle: { color: c.foreground, fontSize: 22, fontWeight: "800" }, sheetSubtitle: { color: c.muted, fontSize: 12, lineHeight: 17, marginTop: 3 }, closeButton: { width: 38, height: 38, borderRadius: 19, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, alignItems: "center", justifyContent: "center" }, sheetScrollContent: { paddingBottom: 2 }, fieldLabel: { color: c.foreground, fontSize: 13, fontWeight: "800", marginBottom: 9, marginTop: 13 }, settingCaption: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 7 }, optionRow: { flexDirection: "row", gap: 8 }, textInput: { minHeight: 49, borderRadius: 13, borderWidth: 1.2, borderColor: c.border, backgroundColor: c.surface, color: c.foreground, fontSize: 14, paddingHorizontal: 13 }, inputHint: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 7 }, roomCodeInput: { letterSpacing: 4, fontSize: 18, fontWeight: "800", textAlign: "center" }, choice: { flex: 1, minHeight: 43, borderWidth: 1.2, borderColor: c.border, backgroundColor: c.surface, alignItems: "center", justifyContent: "center", borderRadius: 13, paddingHorizontal: 7 }, choiceSelected: { borderColor: c.primary, backgroundColor: selectedSurface }, choiceText: { color: c.foreground, fontSize: 12, fontWeight: "700" }, choiceTextSelected: { color: c.primary }, difficultyStack: { gap: 7 }, difficultyOption: { minHeight: 60, borderRadius: 14, borderWidth: 1.2, borderColor: c.border, backgroundColor: c.surface, paddingHorizontal: 14, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }, difficultyOptionSelected: { borderColor: c.primary, backgroundColor: selectedSurface }, difficultyCopy: { flex: 1 }, difficultyName: { color: c.foreground, fontSize: 14, fontWeight: "800" }, difficultyDesc: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 2 }, sheetAction: { marginTop: 22 }, settingLine: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14, paddingVertical: 16, borderBottomWidth: 1, borderColor: c.border }, settingCopy: { flex: 1 }, settingTitle: { color: c.foreground, fontSize: 14, fontWeight: "800" }, settingDetail: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 3 }, ruleEntry: { flexDirection: "row", alignItems: "center", gap: 11, paddingVertical: 13, borderBottomWidth: 1, borderColor: c.border }, ruleEntryIcon: { width: 37, height: 37, borderRadius: 12, backgroundColor: selectedSurface, alignItems: "center", justifyContent: "center" }, ruleEntryCopy: { flex: 1 }, ruleEntryTitle: { color: c.foreground, fontSize: 14, fontWeight: "800" }, ruleEntryText: { color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 2 }, rulesIntro: { flexDirection: "row", gap: 10, padding: 13, backgroundColor: selectedSurface, borderRadius: 15, alignItems: "center", marginTop: 4 }, rulesIntroText: { flex: 1, color: c.foreground, fontSize: 12, lineHeight: 17, fontWeight: "600" }, ruleCard: { flexDirection: "row", gap: 11, paddingVertical: 14, borderBottomWidth: 1, borderColor: c.border }, ruleIndex: { color: c.primary, fontSize: 13, fontWeight: "900", width: 26 }, ruleCopy: { flex: 1 }, ruleTitle: { color: c.foreground, fontSize: 14, fontWeight: "800" }, ruleText: { color: c.muted, fontSize: 12, lineHeight: 18, marginTop: 3 }, ruleSection: { paddingVertical: 14, borderBottomWidth: 1, borderColor: c.border }, ruleSectionHeader: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 8 }, ruleSectionIcon: { width: 31, height: 31, borderRadius: 10, backgroundColor: selectedSurface, alignItems: "center", justifyContent: "center" }, ruleSectionTitle: { flex: 1, color: c.foreground, fontSize: 14, lineHeight: 20, fontWeight: "800" }, ruleSectionIndex: { color: c.primary, fontSize: 11, fontWeight: "900" }, ruleBullet: { flexDirection: "row", alignItems: "flex-start", gap: 7, paddingLeft: 4, paddingVertical: 4 }, ruleBulletMarker: { width: 10, color: c.primary, fontSize: 18, lineHeight: 19, fontWeight: "900" }, ruleBulletText: { flex: 1, color: c.muted, fontSize: 12, lineHeight: 19 }, secondaryButton: { height: 47, borderRadius: 15, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, marginTop: 18, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center" }, secondaryButtonText: { color: c.foreground, fontSize: 14, fontWeight: "800" }, leaveButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, height: 48, marginTop: 22, borderRadius: 15, borderWidth: 1, borderColor: c.error, backgroundColor: dark ? "#351F1C" : "#FFF8F6" }, leaveButtonText: { color: c.error, fontSize: 14, fontWeight: "800" }, resultOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.62)", padding: 23, justifyContent: "center" }, resultCard: { backgroundColor: c.background, borderRadius: 26, padding: 24, alignItems: "center", borderWidth: 1, borderColor: c.border }, resultIcon: { width: 67, height: 67, borderRadius: 34, alignItems: "center", justifyContent: "center" }, resultTitle: { color: c.foreground, fontWeight: "800", fontSize: 23, marginTop: 13 }, resultSummary: { color: c.primary, fontWeight: "800", fontSize: 15, marginTop: 4 }, scoreRow: { flexDirection: "row", width: "100%", backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 16, marginTop: 19, padding: 13, alignItems: "center", justifyContent: "space-evenly" }, scoreItem: { alignItems: "center", gap: 4, flex: 1 }, scoreStone: { width: 18, height: 18, borderRadius: 9, borderWidth: 1 }, scoreLabel: { color: c.muted, fontSize: 11 }, scoreValue: { color: c.foreground, fontSize: 16, fontWeight: "800" }, scoreDivider: { height: 38, width: 1, backgroundColor: c.border }, resultHint: { textAlign: "center", color: c.muted, fontSize: 11, lineHeight: 16, marginTop: 16 }, resultPrimary: { width: "100%", marginTop: 21 }, resultSecondary: { height: 42, justifyContent: "center", alignItems: "center", marginTop: 5 }, resultSecondaryText: { color: c.muted, fontSize: 13, fontWeight: "800" },
  });
}
