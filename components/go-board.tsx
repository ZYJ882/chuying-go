import { useState } from "react";
import { LayoutChangeEvent, Pressable, StyleSheet, View } from "react-native";
import Svg, { Circle, G, Line, Text as SvgText } from "react-native-svg";

import { BLACK, EMPTY, Point, Stone, WHITE } from "@/lib/go-engine";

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

export function GoBoard({ board, boardSize, lastMove, onPlace, disabled = false, showCoordinates = false }: GoBoardProps) {
  const [containerWidth, setContainerWidth] = useState(0);
  const size = Math.max(260, Math.min(containerWidth || 360, 430));
  const padding = boardSize === 19 ? 21 : 20;
  const cell = (size - padding * 2) / (boardSize - 1);
  const stoneRadius = Math.max(9, cell * 0.47);

  const onLayout = (event: LayoutChangeEvent) => setContainerWidth(event.nativeEvent.layout.width);
  const onPress = (event: { nativeEvent: { locationX: number; locationY: number } }) => {
    if (disabled) return;
    const col = Math.round((event.nativeEvent.locationX - padding) / cell);
    const row = Math.round((event.nativeEvent.locationY - padding) / cell);
    if (row >= 0 && col >= 0 && row < boardSize && col < boardSize) onPlace({ row, col });
  };

  return (
    <View style={styles.outer} onLayout={onLayout}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="围棋棋盘"
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.pressable, { width: size, height: size }, pressed && !disabled && styles.pressed]}
      >
        <Svg width={size} height={size}>
          <Circle cx={size / 2} cy={size / 2} r={size / 2 - 1} fill="#D9AF70" />
          {Array.from({ length: boardSize }, (_, index) => {
            const offset = padding + index * cell;
            return (
              <Line
                key={`vertical-${index}`}
                x1={offset}
                y1={padding}
                x2={offset}
                y2={size - padding}
                stroke="#6D4E2B"
                strokeWidth={index === 0 || index === boardSize - 1 ? 1.45 : 0.8}
              />
            );
          })}
          {Array.from({ length: boardSize }, (_, index) => {
            const offset = padding + index * cell;
            return (
              <Line
                key={`horizontal-${index}`}
                x1={padding}
                y1={offset}
                x2={size - padding}
                y2={offset}
                stroke="#6D4E2B"
                strokeWidth={index === 0 || index === boardSize - 1 ? 1.45 : 0.8}
              />
            );
          })}
          {starPoints(boardSize).map((point) => (
            <Circle key={`star-${point.row}-${point.col}`} cx={padding + point.col * cell} cy={padding + point.row * cell} r={Math.max(2.2, cell * 0.08)} fill="#5E4025" />
          ))}
          {showCoordinates && Array.from({ length: boardSize }, (_, index) => (
            <SvgText key={`top-${index}`} x={padding + index * cell} y={12} textAnchor="middle" fill="#6D4E2B" fontSize={8} fontWeight="600">
              {columnLetter(index)}
            </SvgText>
          ))}
          {board.map((row, rowIndex) => row.map((stone, colIndex) => {
            if (stone === EMPTY) return null;
            const cx = padding + colIndex * cell;
            const cy = padding + rowIndex * cell;
            const isLast = lastMove?.row === rowIndex && lastMove.col === colIndex;
            return (
              <G key={`stone-wrap-${rowIndex}-${colIndex}`}>
                <Circle cx={cx + stoneRadius * 0.08} cy={cy + stoneRadius * 0.12} r={stoneRadius} fill="rgba(66, 45, 23, 0.18)" />
                <Circle cx={cx} cy={cy} r={stoneRadius} fill={stone === BLACK ? "#17231F" : "#F8F5EE"} stroke={stone === WHITE ? "#AFA99C" : "#0C110F"} strokeWidth={stone === WHITE ? 0.9 : 0.4} />
                {stone === BLACK && <Circle cx={cx - stoneRadius * 0.28} cy={cy - stoneRadius * 0.3} r={stoneRadius * 0.24} fill="rgba(255,255,255,0.12)" />}
                {isLast && <Circle cx={cx} cy={cy} r={Math.max(2.3, stoneRadius * 0.24)} fill={stone === BLACK ? "#D9AF70" : "#167A67"} />}
              </G>
            );
          }))}
        </Svg>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: { alignItems: "center", width: "100%" },
  pressable: { borderRadius: 999, overflow: "hidden", shadowColor: "#5B3A17", shadowOpacity: 0.24, shadowRadius: 15, shadowOffset: { width: 0, height: 7 }, elevation: 6 },
  pressed: { opacity: 0.92, transform: [{ scale: 0.992 }] },
});
