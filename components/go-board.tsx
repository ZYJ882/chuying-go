import { memo, useCallback, useMemo, useState } from "react";
import { LayoutChangeEvent, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, Defs, G, Line, LinearGradient, Rect, Stop, Text as SvgText } from "react-native-svg";

import { BLACK, EMPTY, Point, Stone } from "@/lib/go-engine";

type GoBoardProps = {
  board: Stone[][];
  boardSize: number;
  lastMove: Point | null;
  onPlace: (point: Point) => void;
  disabled?: boolean;
  showCoordinates?: boolean;
};

const starPoints = (boardSize: number) => {
  if (boardSize === 9) return [2, 4, 6].flatMap((row) => [2, 4, 6].map((col) => ({ row, col })));
  if (boardSize === 13) return [3, 6, 9].flatMap((row) => [3, 6, 9].map((col) => ({ row, col })));
  return [3, 9, 15].flatMap((row) => [3, 9, 15].map((col) => ({ row, col })));
};

const columnLetter = (index: number) => String.fromCharCode(65 + (index >= 8 ? index + 1 : index));

/**
 * 传统方形棋盘：网格四边完整可见，木纹以渐变呈现；静态网格和动态棋子分层缓存，
 * 避免每次落子重复创建全部 SVG 元素。
 */
export const GoBoard = memo(function GoBoard({ board, boardSize, lastMove, onPlace, disabled = false, showCoordinates = false }: GoBoardProps) {
  const [containerWidth, setContainerWidth] = useState(0);
  const size = Math.max(270, Math.min(containerWidth || 360, 430));
  const boardInset = showCoordinates ? (boardSize === 19 ? 32 : 28) : 22;
  const cell = (size - boardInset * 2) / (boardSize - 1);
  const stoneRadius = Math.max(9, cell * 0.445);

  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const width = event.nativeEvent.layout.width;
    setContainerWidth((previous) => (previous === width ? previous : width));
  }, []);

  const onPress = useCallback((event: { nativeEvent: { locationX: number; locationY: number } }) => {
    if (disabled) return;
    const col = Math.round((event.nativeEvent.locationX - boardInset) / cell);
    const row = Math.round((event.nativeEvent.locationY - boardInset) / cell);
    if (row >= 0 && col >= 0 && row < boardSize && col < boardSize) onPlace({ row, col });
  }, [boardInset, boardSize, cell, disabled, onPlace]);

  const gridNodes = useMemo(() => {
    const lines = Array.from({ length: boardSize }, (_, index) => {
      const offset = boardInset + index * cell;
      const edge = index === 0 || index === boardSize - 1;
      return <G key={`grid-${index}`}><Line x1={offset} y1={boardInset} x2={offset} y2={size - boardInset} stroke="#56371D" strokeWidth={edge ? 1.55 : 0.85} /><Line x1={boardInset} y1={offset} x2={size - boardInset} y2={offset} stroke="#56371D" strokeWidth={edge ? 1.55 : 0.85} /></G>;
    });
    const stars = starPoints(boardSize).map((point) => <Circle key={`star-${point.row}-${point.col}`} cx={boardInset + point.col * cell} cy={boardInset + point.row * cell} r={Math.max(2.2, cell * 0.085)} fill="#49301C" />);
    if (!showCoordinates) return <>{lines}{stars}</>;
    const letters = Array.from({ length: boardSize }, (_, index) => <SvgText key={`top-${index}`} x={boardInset + index * cell} y={boardInset - 10} textAnchor="middle" fill="#63431F" fontSize={Math.max(8, cell * 0.22)} fontWeight="700">{columnLetter(index)}</SvgText>);
    const numbers = Array.from({ length: boardSize }, (_, index) => <SvgText key={`left-${index}`} x={boardInset - 10} y={boardInset + index * cell + 3} textAnchor="middle" fill="#63431F" fontSize={Math.max(8, cell * 0.22)} fontWeight="700">{boardSize - index}</SvgText>);
    return <>{lines}{stars}{letters}{numbers}</>;
  }, [boardInset, boardSize, cell, showCoordinates, size]);

  const stoneNodes = useMemo(() => board.map((row, rowIndex) => row.map((stone, colIndex) => {
    if (stone === EMPTY) return null;
    const cx = boardInset + colIndex * cell;
    const cy = boardInset + rowIndex * cell;
    const isLast = lastMove?.row === rowIndex && lastMove.col === colIndex;
    return <G key={`stone-${rowIndex}-${colIndex}`}><Circle cx={cx + stoneRadius * 0.09} cy={cy + stoneRadius * 0.13} r={stoneRadius} fill="rgba(66, 39, 18, 0.25)" /><Circle cx={cx} cy={cy} r={stoneRadius} fill={stone === BLACK ? "#1B1917" : "#FAF5EA"} stroke={stone === BLACK ? "#090909" : "#B5A794"} strokeWidth={stone === BLACK ? 0.7 : 1.05} />{stone === BLACK && <Circle cx={cx - stoneRadius * 0.3} cy={cy - stoneRadius * 0.32} r={stoneRadius * 0.24} fill="rgba(255,255,255,0.15)" />}{isLast && <Circle cx={cx} cy={cy} r={Math.max(2.2, stoneRadius * 0.22)} fill={stone === BLACK ? "#E8C265" : "#177562"} />}</G>;
  })), [board, boardInset, cell, lastMove, stoneRadius]);

  return <View style={styles.outer} onLayout={onLayout}><Pressable accessibilityRole="button" accessibilityLabel="围棋棋盘" disabled={disabled} onPress={onPress} style={({ pressed }) => [styles.pressable, { width: size, height: size }, pressed && !disabled && styles.pressed]}><Svg width={size} height={size}><Defs><LinearGradient id="wood" x1="0" y1="0" x2="1" y2="1"><Stop offset="0" stopColor="#F3D49B" /><Stop offset="0.46" stopColor="#D7A85F" /><Stop offset="1" stopColor="#B67A39" /></LinearGradient><LinearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><Stop offset="0" stopColor="#855126" /><Stop offset="1" stopColor="#5A3218" /></LinearGradient></Defs><Rect x={0} y={0} width={size} height={size} rx={18} fill="url(#rim)" /><Rect x={6} y={6} width={size - 12} height={size - 12} rx={13} fill="url(#wood)" stroke="#F5DBA9" strokeWidth={1.4} />{gridNodes}{stoneNodes}</Svg></Pressable></View>;
});

const styles = StyleSheet.create({
  outer: { alignItems: "center", width: "100%" },
  pressable: { borderRadius: 18, overflow: "hidden", shadowColor: "#3D2410", shadowOpacity: 0.34, shadowRadius: 16, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  pressed: { opacity: 0.94, transform: [{ scale: 0.992 }] },
});
