import { requireNativeModule } from "expo";

export type OfflineAIDiagnostic = {
  boardSize: number;
  policyEntries: number;
  bestPolicyIndex: number;
  bestPolicyLogit: number;
  value: number[];
  elapsedMs: number;
  modelLoadedFrom: string;
};

type ExpoGoOnnxNativeModule = {
  runEmptyBoardDiagnostic: () => Promise<OfflineAIDiagnostic>;
};

export default requireNativeModule<ExpoGoOnnxNativeModule>("ExpoGoOnnx");
