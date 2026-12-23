import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..");
const LIBRARY_DIR = path.join(ROOT, "library");

const TRANSITION_DIR = path.join(LIBRARY_DIR, "transitions");
const EFFECTS_DIR = path.join(LIBRARY_DIR, "effects");
const MOTION_DIR = path.join(LIBRARY_DIR, "motion");
const OVERLAY_DIR = path.join(LIBRARY_DIR, "overlays");
const SFX_DIR = path.join(LIBRARY_DIR, "sfx");

for (const dir of [TRANSITION_DIR, EFFECTS_DIR, MOTION_DIR, OVERLAY_DIR, SFX_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function toSafeId(name) {
  return name.replace(/[^A-Za-z0-9]/g, "");
}

// Generates a valid DaVinci Resolve Fusion GroupOperator transition .setting macro.
// Uses AnimCurves with Source = "Transition" so Edit page duration stretches cleanly.
function buildTransitionSetting(spec) {
  const opName = `FlowFX_${toSafeId(spec.name)}`;
  const easing = spec.easing || "Cubic";
  const method = spec.method || "InOut";
  const blurLen = spec.blurLength ?? 0.04;
  const blurAngle = spec.blurAngle ?? 0;
  const zoomPeak = spec.zoomPeak ?? 1.0;
  const scaleXPeak = spec.scaleXPeak ?? 1.0;
  const scaleYPeak = spec.scaleYPeak ?? 1.0;
  const anglePeak = spec.anglePeak ?? 0;
  const slideX = spec.slideX ?? 0;
  const slideY = spec.slideY ?? 0;
  const flashGain = spec.flashGain ?? 0;
  const dipBlack = spec.dipBlack ?? 0;
  const glowGain = spec.glowGain ?? 0;
  const glowTint = spec.glowTint || { r: 1.0, g: 0.94, b: 0.82 };
  const shakeAmp = spec.shakeAmp ?? 0;
  const rgbShift = spec.rgbShift ?? 0;
  const lensDistort = spec.lensDistort ?? 0;
  const tvTear = spec.tvTear ?? false;
  const gaussBlur = spec.gaussBlur ?? 0;

  // Build optional extra nodes inside the transition chain
  const extraTools = [];
  let prevNode = "xfMain";

  if (blurLen > 0) {
    extraTools.push(`
        dirBlur = DirectionalBlur {
          Inputs = {
            Type = Input { Value = ${spec.zoomBlur ? 2 : 0}, },
            Length = Input {
              SourceOp = "AnimBlur",
              Source = "Value",
            },
            Angle = Input { Value = ${blurAngle}, },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 440, 115 } },
        },
        AnimBlur = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            Scale = Input { Value = ${blurLen}, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "dirBlur";
  }

  if (shakeAmp > 0) {
    extraTools.push(`
        camShake = CameraShake {
          Inputs = {
            XDeviation = Input { Value = ${shakeAmp}, },
            YDeviation = Input { Value = ${shakeAmp}, },
            RotationDeviation = Input { Value = ${(shakeAmp * 18).toFixed(2)}, },
            Speed = Input { Value = 1.6, },
            OverallStrength = Input {
              SourceOp = "AnimShake",
              Source = "Value",
            },
            Edges = Input { Value = 3, },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 560, 115 } },
        },
        AnimShake = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Expo" }, },
            EaseOut = Input { Value = FuID { "Expo" }, },
            Scale = Input { Value = 1.0, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "camShake";
  }

  if (flashGain > 0 || dipBlack > 0) {
    const targetScale = dipBlack > 0 ? -dipBlack : flashGain;
    extraTools.push(`
        bcFlash = BrightnessContrast {
          Inputs = {
            Gain = Input {
              SourceOp = "AnimFlash",
              Source = "Value",
            },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 680, 115 } },
        },
        AnimFlash = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Quad" }, },
            EaseOut = Input { Value = FuID { "Quad" }, },
            Offset = Input { Value = 1.0, },
            Scale = Input { Value = ${targetScale}, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "bcFlash";
  }

  if (glowGain > 0) {
    extraTools.push(`
        softGlow = SoftGlow {
          Inputs = {
            Threshold = Input { Value = 0.25, },
            Gain = Input {
              SourceOp = "AnimGlow",
              Source = "Value",
            },
            XGlowSize = Input { Value = 28, },
            ColorScale = Input { Value = 1, },
            RedScale = Input { Value = ${glowTint.r}, },
            GreenScale = Input { Value = ${glowTint.g}, },
            BlueScale = Input { Value = ${glowTint.b}, },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 800, 115 } },
        },
        AnimGlow = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Sine" }, },
            EaseOut = Input { Value = FuID { "Sine" }, },
            Scale = Input { Value = ${glowGain}, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "softGlow";
  }

  if (rgbShift > 0) {
    extraTools.push(`
        rgbOffset = Transform {
          Inputs = {
            ProcessGreen = Input { Value = 0, },
            ProcessBlue = Input { Value = 0, },
            Center = Input {
              Value = { 0.5, 0.5 },
              Expression = "Point(0.5 + AnimRGB.Value, 0.5)",
            },
            Edges = Input { Value = 3, },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 920, 115 } },
        },
        AnimRGB = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Expo" }, },
            EaseOut = Input { Value = FuID { "Expo" }, },
            Scale = Input { Value = ${rgbShift}, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "rgbOffset";
  }

  if (lensDistort !== 0) {
    extraTools.push(`
        lensWarp = LensDistort {
          Inputs = {
            Mode = Input { Value = 1, },
            DistortionModel = Input { Value = 0, },
            LensDistortionModel = Input { Value = 0, },
            Distortion = Input {
              SourceOp = "AnimLens",
              Source = "Value",
            },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 1040, 115 } },
        },
        AnimLens = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Cubic" }, },
            EaseOut = Input { Value = FuID { "Cubic" }, },
            Scale = Input { Value = ${lensDistort}, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "lensWarp";
  }

  if (tvTear) {
    extraTools.push(`
        tvTearNode = TV {
          Inputs = {
            ScanLines = Input { Value = 0.45, },
            Horizontal = Input { Value = 0.04, },
            Noise = Input { Value = 0.25, },
            Blend = Input {
              SourceOp = "AnimTear",
              Source = "Value",
            },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 1160, 115 } },
        },
        AnimTear = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Expo" }, },
            EaseOut = Input { Value = FuID { "Expo" }, },
            Scale = Input { Value = 1.0, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "tvTearNode";
  }

  if (gaussBlur > 0) {
    extraTools.push(`
        softBlur = Blur {
          Inputs = {
            XBlurSize = Input {
              SourceOp = "AnimGauss",
              Source = "Value",
            },
            Input = Input {
              SourceOp = "${prevNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 1280, 115 } },
        },
        AnimGauss = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Sine" }, },
            EaseOut = Input { Value = FuID { "Sine" }, },
            Scale = Input { Value = ${gaussBlur}, },
            Mirror = Input { Value = 1, },
          },
        },`);
    prevNode = "softBlur";
  }

  const useAspectScale = scaleXPeak !== 1.0 || scaleYPeak !== 1.0;

  const centerExpr =
    slideX !== 0 || slideY !== 0
      ? `Expression = "Point(0.5 + (${slideX}) * AnimSlide.Value, 0.5 + (${slideY}) * AnimSlide.Value)",`
      : "";

  const sizeExpr =
    zoomPeak !== 1.0
      ? `SourceOp = "AnimZoom", Source = "Value",`
      : `Value = 1.0,`;

  const angleExpr =
    anglePeak !== 0
      ? `SourceOp = "AnimAngle", Source = "Value",`
      : `Value = 0.0,`;

  return `{
  Tools = ordered() {
    ${opName} = GroupOperator {
      CtrlWZoom = false,
      CustomData = {
        FlowFX = {
          Id = "${spec.id}",
          Category = "${spec.category}",
          CapCutReference = "${spec.capcutReference}",
        },
      },
      Inputs = ordered() {
        MainInput1 = InstanceInput {
          SourceOp = "dissolveCore",
          Source = "Background",
        },
        MainInput2 = InstanceInput {
          SourceOp = "dissolveCore",
          Source = "Foreground",
        },
        InputIntensity = InstanceInput {
          SourceOp = "xfMain",
          Source = "Size",
          Name = "Zoom Intensity",
          Default = 1.0,
        },
      },
      Outputs = {
        MainOutput1 = InstanceOutput {
          SourceOp = "${prevNode}",
          Source = "Output",
        },
      },
      ViewInfo = GroupInfo { Pos = { 220, 115 } },
      Tools = ordered() {
        dissolveCore = Dissolve {
          Transitions = {
            [0] = "DFTDissolve",
          },
          Inputs = {
            Mix = Input {
              SourceOp = "AnimMix",
              Source = "Value",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 110, 115 } },
        },
        AnimMix = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            EasingMethod = Input { Value = FuID { "${method}" }, },
          },
        },
        xfMain = Transform {
          Inputs = {
            Center = Input {
              Value = { 0.5, 0.5 },
              ${centerExpr}
            },
            Size = Input {
              ${sizeExpr}
            },
            ${useAspectScale ? `UseSizeAndAspect = Input { Value = 0, },
            XSize = Input { SourceOp = "AnimScaleX", Source = "Value", },
            YSize = Input { SourceOp = "AnimScaleY", Source = "Value", },` : ""}
            Angle = Input {
              ${angleExpr}
            },
            Edges = Input { Value = 3, },
            Input = Input {
              SourceOp = "dissolveCore",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 280, 115 } },
        },
        AnimSlide = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            Scale = Input { Value = 1.0, },
            Mirror = Input { Value = 1, },
          },
        },
        AnimZoom = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            Offset = Input { Value = 1.0, },
            Scale = Input { Value = ${(zoomPeak - 1.0).toFixed(3)}, },
            Mirror = Input { Value = 1, },
          },
        },
        AnimAngle = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            Scale = Input { Value = ${anglePeak}, },
            Mirror = Input { Value = 1, },
          },
        },${useAspectScale ? `
        AnimScaleX = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            Offset = Input { Value = 1.0, },
            Scale = Input { Value = ${(scaleXPeak - 1.0).toFixed(3)}, },
            Mirror = Input { Value = 1, },
          },
        },
        AnimScaleY = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Transition" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "${easing}" }, },
            EaseOut = Input { Value = FuID { "${easing}" }, },
            Offset = Input { Value = 1.0, },
            Scale = Input { Value = ${(scaleYPeak - 1.0).toFixed(3)}, },
            Mirror = Input { Value = 1, },
          },
        },` : ""}${extraTools.join("")}
      },
    },
  },
  ActiveTool = "${opName}",
}
`;
}

// Generates a valid DaVinci Resolve Edit Effect / Adjustment Clip .setting macro
function buildEffectSetting(spec) {
  const opName = `FlowFX_${toSafeId(spec.name)}`;
  let innerTools = "";
  let outputNode = "fxMain";
  let inputNode = "fxMain";
  let exposedInputs = "";

  switch (spec.effectKind) {
    case "glow":
      innerTools = `
        fxMain = SoftGlow {
          Inputs = {
            Threshold = Input { Value = ${spec.threshold ?? 0.35}, },
            Gain = Input { Value = ${spec.gain ?? 1.6}, },
            XGlowSize = Input { Value = ${spec.glowSize ?? 22}, },
            ColorScale = Input { Value = 1, },
            RedScale = Input { Value = ${spec.tint?.r ?? 1.0}, },
            GreenScale = Input { Value = ${spec.tint?.g ?? 0.92}, },
            BlueScale = Input { Value = ${spec.tint?.b ?? 0.85}, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputGlowGain = InstanceInput { SourceOp = "fxMain", Source = "Gain", Name = "Glow Intensity", Default = ${spec.gain ?? 1.6}, },
        InputGlowSize = InstanceInput { SourceOp = "fxMain", Source = "XGlowSize", Name = "Glow Spread", Default = ${spec.glowSize ?? 22}, },`;
      break;

    case "vhs":
      innerTools = `
        fxMain = Transform {
          Inputs = {
            ProcessGreen = Input { Value = 0, },
            ProcessBlue = Input { Value = 0, },
            Center = Input { Value = { 0.504, 0.5 }, },
            Edges = Input { Value = 3, },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 115 } },
        },
        tvScan = TV {
          Inputs = {
            ScanLines = Input { Value = 0.28, },
            Horizontal = Input { Value = 0.002, },
            Noise = Input { Value = 0.08, },
            Input = Input { SourceOp = "fxMain", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 340, 115 } },
        },`;
      outputNode = "tvScan";
      exposedInputs = `
        InputScanLines = InstanceInput { SourceOp = "tvScan", Source = "ScanLines", Name = "Scanlines", Default = 0.28, },
        InputNoise = InstanceInput { SourceOp = "tvScan", Source = "Noise", Name = "Tape Noise", Default = 0.08, },`;
      break;

    case "dv90s":
      innerTools = `
        fxMain = ColorCorrector {
          Inputs = {
            MasterRGBSaturation = Input { Value = 0.86, },
            MasterRGBGain = Input { Value = 1.05, },
            MasterRedGain = Input { Value = 1.06, },
            MasterBlueGain = Input { Value = 0.94, },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 115 } },
        },
        grain = FilmGrain {
          Inputs = {
            Power = Input { Value = 0.24, },
            Size = Input { Value = 1.35, },
            Input = Input { SourceOp = "fxMain", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 340, 115 } },
        },`;
      outputNode = "grain";
      exposedInputs = `
        InputGrain = InstanceInput { SourceOp = "grain", Source = "Power", Name = "DV Grain", Default = 0.24, },`;
      break;

    case "blur":
      innerTools = `
        fxMain = DirectionalBlur {
          Inputs = {
            Type = Input { Value = ${spec.blurType ?? 0}, },
            Length = Input { Value = ${spec.blurLength ?? 0.035}, },
            Angle = Input { Value = ${spec.blurAngle ?? 90}, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputBlurLength = InstanceInput { SourceOp = "fxMain", Source = "Length", Name = "Blur Strength", Default = ${spec.blurLength ?? 0.035}, },`;
      break;

    case "shake":
      innerTools = `
        fxMain = CameraShake {
          Inputs = {
            XDeviation = Input { Value = 0.14, },
            YDeviation = Input { Value = 0.14, },
            RotationDeviation = Input { Value = 1.8, },
            Speed = Input { Value = 0.45, },
            OverallStrength = Input { Value = 0.6, },
            Edges = Input { Value = 3, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputStrength = InstanceInput { SourceOp = "fxMain", Source = "OverallStrength", Name = "Shake Strength", Default = 0.6, },
        InputSpeed = InstanceInput { SourceOp = "fxMain", Source = "Speed", Name = "Shake Speed", Default = 0.45, },`;
      break;

    case "rgb":
      innerTools = `
        fxMain = Transform {
          Inputs = {
            ProcessGreen = Input { Value = 0, },
            ProcessBlue = Input { Value = 0, },
            Center = Input { Value = { 0.506, 0.5 }, },
            Edges = Input { Value = 3, },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 115 } },
        },
        blueShift = Transform {
          Inputs = {
            ProcessRed = Input { Value = 0, },
            ProcessGreen = Input { Value = 0, },
            Center = Input { Value = { 0.494, 0.5 }, },
            Edges = Input { Value = 3, },
            Input = Input { SourceOp = "fxMain", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 340, 115 } },
        },`;
      outputNode = "blueShift";
      exposedInputs = `
        InputRedShift = InstanceInput { SourceOp = "fxMain", Source = "Center", Name = "Red Channel Offset", },`;
      break;

    case "negative":
      innerTools = `
        fxMain = ChannelBoolean {
          Inputs = {
            Operation = Input { Value = 10, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputBlend = InstanceInput { SourceOp = "fxMain", Source = "Blend", Name = "Negative Mix", Default = 1.0, },`;
      break;

    case "fisheye":
      innerTools = `
        fxMain = LensDistort {
          Inputs = {
            Mode = Input { Value = 1, },
            Distortion = Input { Value = -0.32, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputDistortion = InstanceInput { SourceOp = "fxMain", Source = "Distortion", Name = "Fisheye Curve", Default = -0.32, },`;
      break;

    case "vignette":
      innerTools = `
        vigMask = EllipseMask {
          Inputs = {
            Invert = Input { Value = 1, },
            SoftEdge = Input { Value = 0.22, },
            Width = Input { Value = 0.88, },
            Height = Input { Value = 0.82, },
          },
          ViewInfo = OperatorInfo { Pos = { 160, 210 } },
        },
        fxMain = BrightnessContrast {
          Inputs = {
            Gain = Input { Value = 0.35, },
            EffectMask = Input { SourceOp = "vigMask", Source = "Mask", },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputVignetteGain = InstanceInput { SourceOp = "fxMain", Source = "Gain", Name = "Edge Darkness", Default = 0.35, },`;
      break;

    case "teal_orange":
      innerTools = `
        fxMain = ColorCorrector {
          Inputs = {
            ShadowsRedGain = Input { Value = 0.86, },
            ShadowsGreenGain = Input { Value = 1.04, },
            ShadowsBlueGain = Input { Value = 1.14, },
            HighlightsRedGain = Input { Value = 1.14, },
            HighlightsGreenGain = Input { Value = 1.03, },
            HighlightsBlueGain = Input { Value = 0.86, },
            MasterRGBContrast = Input { Value = 1.12, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputContrast = InstanceInput { SourceOp = "fxMain", Source = "MasterRGBContrast", Name = "Contrast", Default = 1.12, },`;
      break;

    case "noir":
      innerTools = `
        fxMain = ColorCorrector {
          Inputs = {
            MasterRGBSaturation = Input { Value = 0.0, },
            MasterRGBContrast = Input { Value = 1.32, },
            MasterRGBGamma = Input { Value = 0.92, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputContrast = InstanceInput { SourceOp = "fxMain", Source = "MasterRGBContrast", Name = "Noir Contrast", Default = 1.32, },`;
      break;

    case "cyberpunk":
      innerTools = `
        fxMain = ColorCorrector {
          Inputs = {
            ShadowsRedGain = Input { Value = 0.84, },
            ShadowsBlueGain = Input { Value = 1.24, },
            HighlightsRedGain = Input { Value = 1.22, },
            HighlightsGreenGain = Input { Value = 0.88, },
            HighlightsBlueGain = Input { Value = 1.18, },
            MasterRGBSaturation = Input { Value = 1.28, },
            MasterRGBContrast = Input { Value = 1.16, },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 115 } },
        },
        cyberGlow = SoftGlow {
          Inputs = {
            Threshold = Input { Value = 0.48, },
            Gain = Input { Value = 1.2, },
            XGlowSize = Input { Value = 18, },
            ColorScale = Input { Value = 1, },
            RedScale = Input { Value = 1.0, },
            GreenScale = Input { Value = 0.45, },
            BlueScale = Input { Value = 1.0, },
            Input = Input { SourceOp = "fxMain", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 340, 115 } },
        },`;
      outputNode = "cyberGlow";
      exposedInputs = `
        InputGlow = InstanceInput { SourceOp = "cyberGlow", Source = "Gain", Name = "Neon Glow", Default = 1.2, },`;
      break;

    case "mosaic":
      innerTools = `
        fxMain = MosaicBlur {
          Inputs = {
            PixelFrequency = Input { Value = 42, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputPixelFreq = InstanceInput { SourceOp = "fxMain", Source = "PixelFrequency", Name = "Pixel Size", Default = 42, },`;
      break;

    case "crt":
      innerTools = `
        fxMain = TV {
          Inputs = {
            ScanLines = Input { Value = 0.55, },
            Horizontal = Input { Value = 0.005, },
            Noise = Input { Value = 0.14, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputScanLines = InstanceInput { SourceOp = "fxMain", Source = "ScanLines", Name = "CRT Scanlines", Default = 0.55, },`;
      break;

    case "sharpen":
      innerTools = `
        fxMain = UnsharpMask {
          Inputs = {
            XSize = Input { Value = 1.6, },
            Gain = Input { Value = 1.45, },
            Threshold = Input { Value = 0.02, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputGain = InstanceInput { SourceOp = "fxMain", Source = "Gain", Name = "Sharpen Amount", Default = 1.45, },`;
      break;

    case "grain":
    default:
      innerTools = `
        fxMain = FilmGrain {
          Inputs = {
            Power = Input { Value = 0.32, },
            Size = Input { Value = 1.15, },
            Softness = Input { Value = 0.25, },
          },
          ViewInfo = OperatorInfo { Pos = { 240, 115 } },
        },`;
      exposedInputs = `
        InputPower = InstanceInput { SourceOp = "fxMain", Source = "Power", Name = "Grain Power", Default = 0.32, },`;
      break;
  }

  return `{
  Tools = ordered() {
    ${opName} = GroupOperator {
      CtrlWZoom = false,
      CustomData = {
        FlowFX = {
          Id = "${spec.id}",
          Category = "${spec.category}",
          CapCutReference = "${spec.capcutReference}",
        },
      },
      Inputs = ordered() {
        MainInput1 = InstanceInput {
          SourceOp = "${inputNode}",
          Source = "Input",
        },${exposedInputs}
      },
      Outputs = {
        MainOutput1 = InstanceOutput {
          SourceOp = "${outputNode}",
          Source = "Output",
        },
      },
      ViewInfo = GroupInfo { Pos = { 220, 115 } },
      Tools = ordered() {${innerTools}
      },
    },
  },
  ActiveTool = "${opName}",
}
`;
}

// Generates aspect-safe Fusion Motion Graphics .setting macros across 5 archetypes
function buildMotionSetting(spec) {
  const opName = `FlowFX_${toSafeId(spec.name)}`;
  const archetype = spec.archetype || "title";
  const accent = spec.accent || { r: 0.961, g: 0.62, b: 0.043 };
  const fontSize = spec.fontSize ?? 0.085;
  const posX = spec.posX ?? 0.5;
  const posY = spec.posY ?? 0.5;
  const hasSubtitle = Boolean(spec.subtitleText);

  if (archetype === "progress_bar") {
    const barY = spec.posY ?? 0.96;
    const barHeight = spec.barHeight ?? 0.012;
    const barWidth = spec.barWidth ?? 1.0;
    const showTrack = spec.showTrack !== false;
    const showLabel = Boolean(spec.showLabel);

    const trackNodes = showTrack
      ? `
        trackMask = RectangleMask {
          Inputs = {
            Width = Input { Value = ${barWidth}, },
            Height = Input { Value = ${barHeight}, },
            Center = Input { Value = { 0.5, ${barY} }, },
            CornerRadius = Input { Value = ${spec.cornerRadius ?? 0}, },
          },
          ViewInfo = OperatorInfo { Pos = { 60, 40 } },
        },
        trackBg = Background {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            TopLeftRed = Input { Value = 0.125, },
            TopLeftGreen = Input { Value = 0.141, },
            TopLeftBlue = Input { Value = 0.176, },
            TopLeftAlpha = Input { Value = 0.85, },
            EffectMask = Input { SourceOp = "trackMask", Source = "Mask", },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 40 } },
        },`
      : `
        trackBg = Background {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            TopLeftAlpha = Input { Value = 0, },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 40 } },
        },`;

    const labelNodes = showLabel
      ? `
        stepLabel = TextPlus {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            StyledText = Input { Value = "${spec.sampleText}", },
            Font = Input { Value = "Open Sans", },
            Style = Input { Value = "Bold", },
            Size = Input { Value = 0.036, },
            Center = Input { Value = { 0.18, ${(barY + 0.045).toFixed(3)} }, },
          },
          ViewInfo = OperatorInfo { Pos = { 460, 40 } },
        },
        mergeFinal = Merge {
          Inputs = {
            Background = Input { SourceOp = "mergeBar", Source = "Output", },
            Foreground = Input { SourceOp = "stepLabel", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 560, 115 } },
        },`
      : "";

    const finalOut = showLabel ? "mergeFinal" : "mergeBar";
    const labelInput = showLabel
      ? `
        InputText = InstanceInput {
          SourceOp = "stepLabel",
          Source = "StyledText",
          Name = "Title Text",
        },`
      : "";

    return `{
  Tools = ordered() {
    ${opName} = GroupOperator {
      CtrlWZoom = false,
      CustomData = {
        FlowFX = {
          Id = "${spec.id}",
          Category = "${spec.category}",
          CapCutReference = "${spec.capcutReference}",
        },
      },
      Inputs = ordered() {${labelInput}
        InputAccentR = InstanceInput {
          SourceOp = "fillBg",
          Source = "TopLeftRed",
          Name = "Accent Color",
          ControlGroup = 1,
          Default = ${accent.r},
        },
        InputAccentG = InstanceInput {
          SourceOp = "fillBg",
          Source = "TopLeftGreen",
          ControlGroup = 1,
          Default = ${accent.g},
        },
        InputAccentB = InstanceInput {
          SourceOp = "fillBg",
          Source = "TopLeftBlue",
          ControlGroup = 1,
          Default = ${accent.b},
        },
        InputBarHeight = InstanceInput {
          SourceOp = "fillMask",
          Source = "Height",
          Name = "Bar Height",
          Default = ${barHeight},
        },
      },
      Outputs = {
        MainOutput1 = InstanceOutput {
          SourceOp = "${finalOut}",
          Source = "Output",
        },
      },
      ViewInfo = GroupInfo { Pos = { 220, 115 } },
      Tools = ordered() {${trackNodes}
        fillMask = RectangleMask {
          Inputs = {
            Width = Input { SourceOp = "AnimFillWidth", Source = "Value", },
            Height = Input { Value = ${barHeight}, },
            Center = Input {
              Value = { 0.5, ${barY} },
              Expression = "Point(${(0.5 - barWidth / 2).toFixed(3)} + (AnimFillWidth.Value * 0.5), ${barY})",
            },
            CornerRadius = Input { Value = ${spec.cornerRadius ?? 0}, },
          },
          ViewInfo = OperatorInfo { Pos = { 60, 160 } },
        },
        AnimFillWidth = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Duration" }, },
            Curve = Input { Value = FuID { "Linear" }, },
            Offset = Input { Value = 0.0, },
            Scale = Input { Value = ${barWidth}, },
          },
        },
        fillBg = Background {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            TopLeftRed = Input { Value = ${accent.r}, },
            TopLeftGreen = Input { Value = ${accent.g}, },
            TopLeftBlue = Input { Value = ${accent.b}, },
            EffectMask = Input { SourceOp = "fillMask", Source = "Mask", },
          },
          ViewInfo = OperatorInfo { Pos = { 220, 160 } },
        },
        mergeBar = Merge {
          Inputs = {
            Background = Input { SourceOp = "trackBg", Source = "Output", },
            Foreground = Input { SourceOp = "fillBg", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 380, 115 } },
        },${labelNodes}
      },
    },
  },
  ActiveTool = "${opName}",
}
`;
  }

  if (archetype === "lower_third" || archetype === "callout" || archetype === "badge") {
    const bgW = spec.bgWidth ?? 0.34;
    const bgH = spec.bgHeight ?? 0.11;
    const cornerRadius = spec.cornerRadius ?? 0.12;
    const useAccentBar = Boolean(spec.accentBar);
    const barW = spec.accentBarWidth ?? 0.008;
    const barH = spec.accentBarHeight ?? bgH;
    const barX = spec.accentBarX ?? Number((posX - bgW / 2 - 0.014).toFixed(3));
    const barY = spec.accentBarY ?? posY;
    const textAlignX = spec.textAlignX ?? posX;
    const titleY = hasSubtitle ? Number((posY + 0.018).toFixed(3)) : posY;
    const subY = Number((posY - 0.022).toFixed(3));
    const slideX = spec.slideX ?? (archetype === "lower_third" ? -0.06 : 0);
    const slideY = spec.slideY ?? (archetype === "callout" ? -0.04 : 0);

    const cardBgBlock = `
        cardMask = RectangleMask {
          Inputs = {
            Width = Input { Value = ${bgW}, },
            Height = Input { Value = ${bgH}, },
            Center = Input { Value = { ${posX}, ${posY} }, },
            CornerRadius = Input { Value = ${cornerRadius}, },
          },
          ViewInfo = OperatorInfo { Pos = { 60, 40 } },
        },
        cardBg = Background {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            TopLeftRed = Input { Value = ${spec.cardBg?.r ?? 0.094}, },
            TopLeftGreen = Input { Value = ${spec.cardBg?.g ?? 0.106}, },
            TopLeftBlue = Input { Value = ${spec.cardBg?.b ?? 0.133}, },
            TopLeftAlpha = Input { Value = ${spec.cardBg?.a ?? 0.9}, },
            EffectMask = Input { SourceOp = "cardMask", Source = "Mask", },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 40 } },
        },`;

    const accentNodes = useAccentBar
      ? `
        accentMask = RectangleMask {
          Inputs = {
            Width = Input { Value = ${barW}, },
            Height = Input { Value = ${barH}, },
            Center = Input { Value = { ${barX}, ${barY} }, },
            CornerRadius = Input { Value = ${spec.accentCorner ?? 0.2}, },
          },
          ViewInfo = OperatorInfo { Pos = { 60, 140 } },
        },
        accentBg = Background {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            TopLeftRed = Input { Value = ${accent.r}, },
            TopLeftGreen = Input { Value = ${accent.g}, },
            TopLeftBlue = Input { Value = ${accent.b}, },
            EffectMask = Input { SourceOp = "accentMask", Source = "Mask", },
          },
          ViewInfo = OperatorInfo { Pos = { 180, 140 } },
        },
        mergeAccent = Merge {
          Inputs = {
            Background = Input { SourceOp = "cardBg", Source = "Output", },
            Foreground = Input { SourceOp = "accentBg", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 300, 90 } },
        },`
      : "";

    const baseBgNode = useAccentBar ? "mergeAccent" : "cardBg";

    const subtitleNodes = hasSubtitle
      ? `
        subText = TextPlus {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            StyledText = Input { Value = "${spec.subtitleText}", },
            Font = Input { Value = "Open Sans", },
            Style = Input { Value = "Regular", },
            Size = Input { Value = ${(fontSize * 0.62).toFixed(3)}, },
            Center = Input { Value = { ${textAlignX}, ${subY} }, },
            Red1 = Input { Value = 0.647, },
            Green1 = Input { Value = 0.69, },
            Blue1 = Input { Value = 0.769, },
          },
          ViewInfo = OperatorInfo { Pos = { 300, 220 } },
        },
        mergeSub = Merge {
          Inputs = {
            Background = Input { SourceOp = "mergeTitle", Source = "Output", },
            Foreground = Input { SourceOp = "subText", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 480, 160 } },
        },`
      : "";

    const preXfNode = hasSubtitle ? "mergeSub" : "mergeTitle";
    const subtitleInput = hasSubtitle
      ? `
        InputSubtitle = InstanceInput {
          SourceOp = "subText",
          Source = "StyledText",
          Name = "Subtitle Text",
        },`
      : "";
    const accentInputs = useAccentBar
      ? `
        InputAccentR = InstanceInput {
          SourceOp = "accentBg",
          Source = "TopLeftRed",
          Name = "Accent Color",
          ControlGroup = 1,
          Default = ${accent.r},
        },
        InputAccentG = InstanceInput {
          SourceOp = "accentBg",
          Source = "TopLeftGreen",
          ControlGroup = 1,
          Default = ${accent.g},
        },
        InputAccentB = InstanceInput {
          SourceOp = "accentBg",
          Source = "TopLeftBlue",
          ControlGroup = 1,
          Default = ${accent.b},
        },`
      : "";

    const centerExpr =
      slideX !== 0 || slideY !== 0
        ? `Expression = "Point(0.5 + (${slideX}) * (1 - AnimEnter.Value), 0.5 + (${slideY}) * (1 - AnimEnter.Value))",`
        : "";

    return `{
  Tools = ordered() {
    ${opName} = GroupOperator {
      CtrlWZoom = false,
      CustomData = {
        FlowFX = {
          Id = "${spec.id}",
          Category = "${spec.category}",
          CapCutReference = "${spec.capcutReference}",
        },
      },
      Inputs = ordered() {
        InputText = InstanceInput {
          SourceOp = "titleText",
          Source = "StyledText",
          Name = "Title Text",
        },${subtitleInput}
        InputSize = InstanceInput {
          SourceOp = "titleText",
          Source = "Size",
          Name = "Font Size",
          Default = ${fontSize},
        },${accentInputs}
      },
      Outputs = {
        MainOutput1 = InstanceOutput {
          SourceOp = "xfTitle",
          Source = "Output",
        },
      },
      ViewInfo = GroupInfo { Pos = { 220, 115 } },
      Tools = ordered() {${cardBgBlock}${accentNodes}
        titleText = TextPlus {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            StyledText = Input { Value = "${spec.sampleText}", },
            Font = Input { Value = "Open Sans", },
            Style = Input { Value = "Bold", },
            Size = Input { Value = ${fontSize}, },
            Center = Input { Value = { ${textAlignX}, ${titleY} }, },
            Red1 = Input { Value = ${spec.textColor?.r ?? 0.945}, },
            Green1 = Input { Value = ${spec.textColor?.g ?? 0.957}, },
            Blue1 = Input { Value = ${spec.textColor?.b ?? 0.976}, },
          },
          ViewInfo = OperatorInfo { Pos = { 300, 150 } },
        },
        mergeTitle = Merge {
          Inputs = {
            Background = Input { SourceOp = "${baseBgNode}", Source = "Output", },
            Foreground = Input { SourceOp = "titleText", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 420, 115 } },
        },${subtitleNodes}
        xfTitle = Transform {
          Inputs = {
            Center = Input {
              Value = { 0.5, 0.5 },
              ${centerExpr}
            },
            Size = Input {
              SourceOp = "AnimPop",
              Source = "Value",
            },
            Input = Input {
              SourceOp = "${preXfNode}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 580, 115 } },
        },
        AnimEnter = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Duration" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Cubic" }, },
            EaseOut = Input { Value = FuID { "Cubic" }, },
            TimeScale = Input { Value = 3.2, },
          },
        },
        AnimPop = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Duration" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Back" }, },
            EaseOut = Input { Value = FuID { "Cubic" }, },
            Offset = Input { Value = 0.88, },
            Scale = Input { Value = 0.12, },
            TimeScale = Input { Value = 3.6, },
          },
        },
      },
    },
  },
  ActiveTool = "${opName}",
}
`;
  }

  // Default archetype: kinetic title (single or split dual-line)
  const subTitleBlock = hasSubtitle
    ? `
        subText = TextPlus {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            StyledText = Input { Value = "${spec.subtitleText}", },
            Font = Input { Value = "Open Sans", },
            Style = Input { Value = "SemiBold", },
            Size = Input { Value = ${(fontSize * 0.52).toFixed(3)}, },
            Center = Input { Value = { ${posX}, ${(posY - 0.085).toFixed(3)} }, },
            Red1 = Input { Value = ${accent.r}, },
            Green1 = Input { Value = ${accent.g}, },
            Blue1 = Input { Value = ${accent.b}, },
          },
          ViewInfo = OperatorInfo { Pos = { 120, 210 } },
        },
        mergeTitle = Merge {
          Inputs = {
            Background = Input { SourceOp = "titleText", Source = "Output", },
            Foreground = Input { SourceOp = "subText", Source = "Output", },
          },
          ViewInfo = OperatorInfo { Pos = { 230, 150 } },
        },`
    : "";

  const inputForXf = hasSubtitle ? "mergeTitle" : "titleText";
  const subInput = hasSubtitle
    ? `
        InputSubtitle = InstanceInput {
          SourceOp = "subText",
          Source = "StyledText",
          Name = "Subtitle Text",
        },`
    : "";

  return `{
  Tools = ordered() {
    ${opName} = GroupOperator {
      CtrlWZoom = false,
      CustomData = {
        FlowFX = {
          Id = "${spec.id}",
          Category = "${spec.category}",
          CapCutReference = "${spec.capcutReference}",
        },
      },
      Inputs = ordered() {
        InputText = InstanceInput {
          SourceOp = "titleText",
          Source = "StyledText",
          Name = "Title Text",
        },${subInput}
        InputSize = InstanceInput {
          SourceOp = "titleText",
          Source = "Size",
          Name = "Font Size",
          Default = ${fontSize},
        },
      },
      Outputs = {
        MainOutput1 = InstanceOutput {
          SourceOp = "xfTitle",
          Source = "Output",
        },
      },
      ViewInfo = GroupInfo { Pos = { 220, 115 } },
      Tools = ordered() {
        titleText = TextPlus {
          Inputs = {
            UseFrameFormatSettings = Input { Value = 1, },
            StyledText = Input { Value = "${spec.sampleText}", },
            Font = Input { Value = "Open Sans", },
            Style = Input { Value = "Bold", },
            Size = Input { Value = ${fontSize}, },
            Center = Input { Value = { ${posX}, ${posY} }, },
          },
          ViewInfo = OperatorInfo { Pos = { 120, 115 } },
        },${subTitleBlock}
        xfTitle = Transform {
          Inputs = {
            Size = Input {
              SourceOp = "AnimPop",
              Source = "Value",
            },
            Input = Input {
              SourceOp = "${inputForXf}",
              Source = "Output",
            },
          },
          ViewInfo = OperatorInfo { Pos = { 340, 115 } },
        },
        AnimPop = AnimCurves {
          CtrlWZoom = false,
          Inputs = {
            Source = Input { Value = FuID { "Duration" }, },
            Curve = Input { Value = FuID { "Easing" }, },
            EaseIn = Input { Value = FuID { "Back" }, },
            EaseOut = Input { Value = FuID { "Cubic" }, },
            Offset = Input { Value = 0.82, },
            Scale = Input { Value = 0.18, },
            TimeScale = Input { Value = 3.5, },
          },
        },
      },
    },
  },
  ActiveTool = "${opName}",
}
`;
}

const TRANSITION_SPECS = [
  { id: "tr-pull-in-smooth", name: "Pull In Smooth", category: "Zoom", capcutReference: "CapCut Pull In", defaultDurationSec: 0.45, defaultSfx: "whoosh-soft.wav", previewAnim: "pull-in", easing: "Cubic", zoomPeak: 1.55, blurLength: 0.045, zoomBlur: true },
  { id: "tr-pull-out-smooth", name: "Pull Out Smooth", category: "Zoom", capcutReference: "CapCut Pull Out", defaultDurationSec: 0.45, defaultSfx: "whoosh-soft.wav", previewAnim: "pull-out", easing: "Cubic", zoomPeak: 0.72, blurLength: 0.04, zoomBlur: true },
  { id: "tr-fast-zoom-in", name: "Fast Zoom In", category: "Zoom", capcutReference: "CapCut Zoom In", defaultDurationSec: 0.35, defaultSfx: "whoosh-fast.wav", previewAnim: "fast-zoom-in", easing: "Expo", zoomPeak: 1.95, blurLength: 0.065, zoomBlur: true },
  { id: "tr-fast-zoom-out", name: "Fast Zoom Out", category: "Zoom", capcutReference: "CapCut Zoom Out", defaultDurationSec: 0.35, defaultSfx: "whoosh-fast.wav", previewAnim: "fast-zoom-out", easing: "Expo", zoomPeak: 0.62, blurLength: 0.055, zoomBlur: true },
  { id: "tr-spin-zoom-in", name: "Spin Zoom In", category: "Zoom", capcutReference: "CapCut Spin Zoom", defaultDurationSec: 0.5, defaultSfx: "whoosh-spin.wav", previewAnim: "spin-zoom", easing: "Expo", zoomPeak: 1.65, anglePeak: 32, blurLength: 0.05, zoomBlur: true },
  { id: "tr-whip-pan-left", name: "Whip Pan Left", category: "Whip", capcutReference: "CapCut Slide Left", defaultDurationSec: 0.35, defaultSfx: "whip-01.wav", previewAnim: "whip-left", easing: "Expo", slideX: -0.65, blurLength: 0.07, blurAngle: 0 },
  { id: "tr-whip-pan-right", name: "Whip Pan Right", category: "Whip", capcutReference: "CapCut Slide Right", defaultDurationSec: 0.35, defaultSfx: "whip-01.wav", previewAnim: "whip-right", easing: "Expo", slideX: 0.65, blurLength: 0.07, blurAngle: 0 },
  { id: "tr-whip-up", name: "Whip Up", category: "Whip", capcutReference: "CapCut Vertical Whip", defaultDurationSec: 0.35, defaultSfx: "whip-02.wav", previewAnim: "whip-up", easing: "Expo", slideY: 0.65, blurLength: 0.07, blurAngle: 90 },
  { id: "tr-whip-down", name: "Whip Down", category: "Whip", capcutReference: "CapCut Vertical Whip", defaultDurationSec: 0.35, defaultSfx: "whip-02.wav", previewAnim: "whip-down", easing: "Expo", slideY: -0.65, blurLength: 0.07, blurAngle: 90 },
  { id: "tr-diagonal-whip", name: "Diagonal Whip", category: "Whip", capcutReference: "CapCut Diagonal Whip", defaultDurationSec: 0.4, defaultSfx: "whip-03.wav", previewAnim: "whip-diag", easing: "Expo", slideX: -0.5, slideY: 0.5, blurLength: 0.065, blurAngle: 45 },
  { id: "tr-white-flash", name: "White Flash Cut", category: "Flash", capcutReference: "CapCut White Flash", defaultDurationSec: 0.3, defaultSfx: "flash-hit.wav", previewAnim: "white-flash", easing: "Quad", flashGain: 2.8, blurLength: 0 },
  { id: "tr-black-dip", name: "Black Dip Fade", category: "Flash", capcutReference: "CapCut Black Fade", defaultDurationSec: 0.55, defaultSfx: "", previewAnim: "black-dip", easing: "Sine", dipBlack: 1.0, blurLength: 0 },
  { id: "tr-glare-light", name: "Glare Light Flash", category: "Flash", capcutReference: "CapCut Glare", defaultDurationSec: 0.45, defaultSfx: "light-riser.wav", previewAnim: "glare-flash", easing: "Sine", flashGain: 1.4, glowGain: 2.4, blurLength: 0.02 },
  { id: "tr-warm-film-flash", name: "Warm Film Flash", category: "Film", capcutReference: "CapCut Film Burn Flash", defaultDurationSec: 0.45, defaultSfx: "film-burn.wav", previewAnim: "warm-flash", easing: "Sine", flashGain: 1.1, glowGain: 2.8, glowTint: { r: 1.0, g: 0.56, b: 0.2 }, blurLength: 0.015 },
  { id: "tr-camera-shake-hit", name: "Camera Shake Hit", category: "Shake", capcutReference: "CapCut Shake", defaultDurationSec: 0.35, defaultSfx: "bass-hit.wav", previewAnim: "shake-hit", easing: "Expo", shakeAmp: 0.35, blurLength: 0.02 },
  { id: "tr-shake-flash-impact", name: "Shake Flash Impact", category: "Shake", capcutReference: "CapCut Shake + Flash", defaultDurationSec: 0.35, defaultSfx: "impact-drop.wav", previewAnim: "shake-flash", easing: "Expo", shakeAmp: 0.4, flashGain: 2.2, blurLength: 0.025 },
  { id: "tr-rgb-split-glitch", name: "RGB Split Glitch", category: "Glitch", capcutReference: "CapCut Glitch / Chromatic", defaultDurationSec: 0.35, defaultSfx: "glitch-zip.wav", previewAnim: "rgb-glitch", easing: "Expo", rgbShift: 0.032, shakeAmp: 0.16, blurLength: 0.01 },
  { id: "tr-vertical-blur-cut", name: "Vertical Blur Cut", category: "Blur", capcutReference: "CapCut Vertical Blur", defaultDurationSec: 0.4, defaultSfx: "whoosh-soft.wav", previewAnim: "vertical-blur", easing: "Cubic", blurLength: 0.095, blurAngle: 90 },
  { id: "tr-roll-cw", name: "Roll Clockwise", category: "Roll", capcutReference: "CapCut Spin / Reel Roll", defaultDurationSec: 0.45, defaultSfx: "whoosh-spin.wav", previewAnim: "roll-cw", easing: "Expo", anglePeak: -90, zoomPeak: 1.25, blurLength: 0.045, zoomBlur: true },
  { id: "tr-roll-ccw", name: "Roll Counter-CW", category: "Roll", capcutReference: "CapCut Spin Left", defaultDurationSec: 0.45, defaultSfx: "whoosh-spin.wav", previewAnim: "roll-ccw", easing: "Expo", anglePeak: 90, zoomPeak: 1.25, blurLength: 0.045, zoomBlur: true },
  { id: "tr-flip-h", name: "Flip Horizontal", category: "Roll", capcutReference: "CapCut Flip Cut", defaultDurationSec: 0.4, defaultSfx: "whip-02.wav", previewAnim: "flip-h", easing: "Cubic", scaleXPeak: 0.06, blurLength: 0.035, blurAngle: 0 },
  { id: "tr-flip-v", name: "Flip Vertical", category: "Roll", capcutReference: "CapCut Vertical Flip", defaultDurationSec: 0.4, defaultSfx: "whip-02.wav", previewAnim: "flip-v", easing: "Cubic", scaleYPeak: 0.06, blurLength: 0.035, blurAngle: 90 },
  { id: "tr-zoom-crash", name: "Zoom Crash Hard", category: "Zoom", capcutReference: "CapCut Crash Zoom", defaultDurationSec: 0.3, defaultSfx: "impact-drop.wav", previewAnim: "fast-zoom-in", easing: "Expo", zoomPeak: 2.35, shakeAmp: 0.25, blurLength: 0.075, zoomBlur: true },
  { id: "tr-bounce-zoom", name: "Elastic Bounce Zoom", category: "Zoom", capcutReference: "CapCut Bounce Zoom", defaultDurationSec: 0.5, defaultSfx: "whoosh-soft.wav", previewAnim: "pop-title", easing: "Back", zoomPeak: 1.48, blurLength: 0.03, zoomBlur: true },
  { id: "tr-offset-h", name: "Offset Split H", category: "Offset", capcutReference: "CapCut Offset Slide", defaultDurationSec: 0.35, defaultSfx: "whip-01.wav", previewAnim: "whip-left", easing: "Expo", slideX: 0.85, blurLength: 0.05, blurAngle: 0 },
  { id: "tr-offset-v", name: "Offset Split V", category: "Offset", capcutReference: "CapCut Vertical Offset", defaultDurationSec: 0.35, defaultSfx: "whip-02.wav", previewAnim: "whip-up", easing: "Expo", slideY: 0.85, blurLength: 0.05, blurAngle: 90 },
  { id: "tr-spyglass-lens", name: "Spyglass Lens Zoom", category: "Lens", capcutReference: "CapCut Lens Zoom", defaultDurationSec: 0.45, defaultSfx: "whoosh-fast.wav", previewAnim: "lens-zoom", easing: "Cubic", zoomPeak: 1.4, lensDistort: -0.55, blurLength: 0.04, zoomBlur: true },
  { id: "tr-strobe-flicker", name: "Strobe Flicker Cut", category: "Flash", capcutReference: "CapCut Flicker", defaultDurationSec: 0.3, defaultSfx: "flash-hit.wav", previewAnim: "strobe", easing: "Expo", flashGain: 2.4, shakeAmp: 0.12, blurLength: 0 },
  { id: "tr-cold-cyan-flash", name: "Cold Cyan Flash", category: "Flash", capcutReference: "CapCut Ice Glow Flash", defaultDurationSec: 0.45, defaultSfx: "light-riser.wav", previewAnim: "cyan-flash", easing: "Sine", flashGain: 1.0, glowGain: 2.6, glowTint: { r: 0.35, g: 0.88, b: 1.0 }, blurLength: 0.02 },
  { id: "tr-tape-tear-vhs", name: "Tape Tear VHS", category: "Glitch", capcutReference: "CapCut Tape Tear", defaultDurationSec: 0.45, defaultSfx: "glitch-zip.wav", previewAnim: "vhs", easing: "Expo", tvTear: true, rgbShift: 0.024, blurLength: 0.01 },
  { id: "tr-old-tv-off", name: "Old TV Shutdown", category: "Glitch", capcutReference: "CapCut Old TV Off", defaultDurationSec: 0.45, defaultSfx: "tv-off.wav", previewAnim: "tv-off", easing: "Expo", scaleYPeak: 0.04, flashGain: 2.2, tvTear: true, blurLength: 0 },
  { id: "tr-dream-blur", name: "Dream Blur Dissolve", category: "Blur", capcutReference: "CapCut Soft Dream Blur", defaultDurationSec: 0.65, defaultSfx: "", previewAnim: "dream-blur", easing: "Sine", gaussBlur: 24, glowGain: 1.4, blurLength: 0 },
];

const EFFECT_SPECS = [
  { id: "fx-soft-edge-glow", name: "Soft Edge Glow", category: "Glow", capcutReference: "CapCut Edge Glow / Aura", defaultDurationSec: 2.0, previewAnim: "edge-glow", effectKind: "glow", threshold: 0.32, gain: 1.75, glowSize: 24, tint: { r: 0.86, g: 0.96, b: 1.0 } },
  { id: "fx-dreamy-halation", name: "Dreamy Halation", category: "Glow", capcutReference: "CapCut Dreamy Glow", defaultDurationSec: 2.0, previewAnim: "halation", effectKind: "glow", threshold: 0.45, gain: 1.35, glowSize: 32, tint: { r: 1.0, g: 0.68, b: 0.48 } },
  { id: "fx-neon-aura", name: "Neon Aura Glow", category: "Glow", capcutReference: "CapCut Aura 999999", defaultDurationSec: 2.5, previewAnim: "neon-aura", effectKind: "glow", threshold: 0.28, gain: 2.1, glowSize: 28, tint: { r: 0.95, g: 0.35, b: 1.0 } },
  { id: "fx-warm-sun-flare", name: "Warm Sun Flare", category: "Glow", capcutReference: "CapCut Golden Glare", defaultDurationSec: 2.5, previewAnim: "sun-flare", effectKind: "glow", threshold: 0.38, gain: 1.9, glowSize: 40, tint: { r: 1.0, g: 0.78, b: 0.36 } },
  { id: "fx-retro-vhs", name: "Retro VHS Scanline", category: "Retro", capcutReference: "CapCut Retro VHS", defaultDurationSec: 3.0, previewAnim: "vhs", effectKind: "vhs" },
  { id: "fx-90s-dv-cam", name: "90s DV Camcorder", category: "Retro", capcutReference: "CapCut Retro DV", defaultDurationSec: 3.0, previewAnim: "dv90s", effectKind: "dv90s" },
  { id: "fx-crt-monitor", name: "CRT Scanline Monitor", category: "Retro", capcutReference: "CapCut Old TV CRT", defaultDurationSec: 3.0, previewAnim: "vhs", effectKind: "crt" },
  { id: "fx-vertical-motion-blur", name: "Vertical Motion Blur", category: "Blur", capcutReference: "CapCut Vertical Blur", defaultDurationSec: 1.5, previewAnim: "vertical-blur", effectKind: "blur", blurType: 0, blurLength: 0.04, blurAngle: 90 },
  { id: "fx-radial-zoom-blur", name: "Radial Zoom Blur", category: "Blur", capcutReference: "CapCut Zoom Blur", defaultDurationSec: 1.5, previewAnim: "pull-in", effectKind: "blur", blurType: 2, blurLength: 0.045, blurAngle: 0 },
  { id: "fx-handheld-shake", name: "Handheld Camera Shake", category: "Shake", capcutReference: "CapCut Handheld", defaultDurationSec: 3.0, previewAnim: "shake-hit", effectKind: "shake" },
  { id: "fx-chromatic-rgb", name: "Chromatic Aberration RGB", category: "Glitch", capcutReference: "CapCut Chromatic Aberration", defaultDurationSec: 2.0, previewAnim: "rgb-glitch", effectKind: "rgb" },
  { id: "fx-pixel-mosaic", name: "Pixel Mosaic Retro", category: "Glitch", capcutReference: "CapCut Mosaic Blur", defaultDurationSec: 2.0, previewAnim: "mosaic", effectKind: "mosaic" },
  { id: "fx-fisheye-wide", name: "Fisheye Wide Lens", category: "Lens", capcutReference: "CapCut Wide Angle", defaultDurationSec: 3.0, previewAnim: "fisheye", effectKind: "fisheye" },
  { id: "fx-cinema-vignette", name: "Cinema Vignette Dark", category: "Film", capcutReference: "CapCut Dark Vignette", defaultDurationSec: 3.0, previewAnim: "vignette", effectKind: "vignette" },
  { id: "fx-teal-orange", name: "Teal & Orange Grade", category: "Film", capcutReference: "CapCut Cinematic Teal", defaultDurationSec: 3.0, previewAnim: "teal-orange", effectKind: "teal_orange" },
  { id: "fx-warm-film-grain", name: "Warm Film Grain", category: "Film", capcutReference: "CapCut Film Grain", defaultDurationSec: 3.0, previewAnim: "dv90s", effectKind: "grain" },
  { id: "fx-color-negative", name: "Color Negative Flash", category: "Stylized", capcutReference: "CapCut Color Negative", defaultDurationSec: 0.8, previewAnim: "negative", effectKind: "negative" },
  { id: "fx-bw-noir", name: "Black & White Noir", category: "Stylized", capcutReference: "CapCut B&W Contrast", defaultDurationSec: 3.0, previewAnim: "noir", effectKind: "noir" },
  { id: "fx-cyberpunk-tint", name: "Cyberpunk Neon Tint", category: "Stylized", capcutReference: "CapCut Cyberpunk", defaultDurationSec: 3.0, previewAnim: "cyberpunk", effectKind: "cyberpunk" },
  { id: "fx-smart-sharpen", name: "Smart Crisp Sharpen", category: "Enhance", capcutReference: "CapCut Smart Sharpen", defaultDurationSec: 3.0, previewAnim: "sharpen", effectKind: "sharpen" },
];

const MOTION_SPECS = [
  // Titles (3)
  { id: "mg-pop-title", name: "Pop Impact Title", category: "Titles", archetype: "title", previewArchetype: "title-pop", capcutReference: "CapCut Pop-Up Text", defaultDurationSec: 2.0, previewAnim: "pop-title", sampleText: "HEADLINE", fontSize: 0.095, posX: 0.5, posY: 0.5 },
  { id: "mg-reel-hook", name: "Reels Center Hook", category: "Titles", archetype: "title", previewArchetype: "title-hook", capcutReference: "CapCut Reels Hook Title", defaultDurationSec: 1.8, previewAnim: "fast-zoom-in", sampleText: "WATCH THIS", fontSize: 0.105, posX: 0.5, posY: 0.54 },
  { id: "mg-split-headline", name: "Split Kinetic Headline", category: "Titles", archetype: "title", previewArchetype: "title-split", capcutReference: "CapCut Split Title", defaultDurationSec: 2.4, previewAnim: "pop-title", sampleText: "CHAPTER ONE", subtitleText: "THE WORKFLOW", fontSize: 0.088, posX: 0.5, posY: 0.54 },

  // Lower Third (4)
  { id: "mg-lower-third", name: "Lower Third Clean", category: "Lower Third", archetype: "lower_third", previewArchetype: "lower-third-clean", capcutReference: "CapCut Minimal Lower Third", defaultDurationSec: 3.0, previewAnim: "whip-right", sampleText: "SPEAKER NAME", subtitleText: "CREATIVE DIRECTOR", fontSize: 0.052, posX: 0.28, posY: 0.16, bgWidth: 0.36, bgHeight: 0.11, cardBg: { r: 0.094, g: 0.106, b: 0.133, a: 0.72 } },
  { id: "mg-lower-third-bar", name: "Lower Third Accent Bar", category: "Lower Third", archetype: "lower_third", previewArchetype: "lower-third-bar", capcutReference: "CapCut Accent Bar Lower Third", defaultDurationSec: 3.2, previewAnim: "whip-right", sampleText: "RINA PRATAMA", subtitleText: "LEAD EDITOR", fontSize: 0.052, posX: 0.30, posY: 0.16, bgWidth: 0.36, bgHeight: 0.11, accentBar: true, accentBarWidth: 0.01, accentBarHeight: 0.11 },
  { id: "mg-lower-third-pill", name: "Lower Third Pill Tag", category: "Lower Third", archetype: "lower_third", previewArchetype: "lower-third-pill", capcutReference: "CapCut Pill Lower Third", defaultDurationSec: 3.0, previewAnim: "pop-title", sampleText: "DIMAS ARYA", subtitleText: "COLORIST", fontSize: 0.048, posX: 0.28, posY: 0.16, bgWidth: 0.34, bgHeight: 0.105, cornerRadius: 0.45 },
  { id: "mg-lower-third-line", name: "Lower Third Broadcast Line", category: "Lower Third", archetype: "lower_third", previewArchetype: "lower-third-line", capcutReference: "CapCut Broadcast Lower Third", defaultDurationSec: 3.5, previewAnim: "whip-right", sampleText: "JAKARTA STUDIO", subtitleText: "LIVE SESSION", fontSize: 0.048, posX: 0.30, posY: 0.16, bgWidth: 0.38, bgHeight: 0.10, accentBar: true, accentBarWidth: 0.38, accentBarHeight: 0.006, accentBarX: 0.30, accentBarY: 0.212, accent: { r: 0.078, g: 0.722, b: 0.651 } },

  // Social Callout (3)
  { id: "mg-callout-note", name: "Kinetic Callout", category: "Social Callout", archetype: "callout", previewArchetype: "callout-note", capcutReference: "CapCut Dynamic Callout", defaultDurationSec: 2.5, previewAnim: "pop-title", sampleText: "KEY POINT", fontSize: 0.06, posX: 0.5, posY: 0.78, bgWidth: 0.34, bgHeight: 0.095, accentBar: true, accentBarWidth: 0.012, accentBarHeight: 0.095 },
  { id: "mg-social-handle", name: "Social Handle Card", category: "Social Callout", archetype: "callout", previewArchetype: "callout-social", capcutReference: "CapCut Social Follow Tag", defaultDurationSec: 3.0, previewAnim: "pop-title", sampleText: "@FLOWFXSTUDIO", subtitleText: "FOLLOW FOR MORE", fontSize: 0.048, posX: 0.26, posY: 0.18, bgWidth: 0.34, bgHeight: 0.11, cornerRadius: 0.35, accentBar: true, accentBarWidth: 0.014, accentBarHeight: 0.06 },
  { id: "mg-subscribe-cta", name: "Subscribe CTA Banner", category: "Social Callout", archetype: "callout", previewArchetype: "callout-cta", capcutReference: "CapCut Subscribe Bar", defaultDurationSec: 3.2, previewAnim: "whip-up", sampleText: "SUBSCRIBE", subtitleText: "TURN ON NOTIFICATIONS", fontSize: 0.052, posX: 0.5, posY: 0.16, bgWidth: 0.42, bgHeight: 0.11, cornerRadius: 0.25, accentBar: true, accentBarWidth: 0.016, accentBarHeight: 0.08, accent: { r: 0.961, g: 0.62, b: 0.043 } },

  // Badges (3)
  { id: "mg-live-badge", name: "Live Status Badge", category: "Badges", archetype: "badge", previewArchetype: "badge-live", capcutReference: "CapCut Live Pill Tag", defaultDurationSec: 3.0, previewAnim: "pop-title", sampleText: "REC LIVE", fontSize: 0.042, posX: 0.15, posY: 0.88, bgWidth: 0.18, bgHeight: 0.072, cornerRadius: 0.4, accentBar: true, accentBarWidth: 0.014, accentBarHeight: 0.024, accentBarX: 0.08, accentBarY: 0.88, accent: { r: 0.973, g: 0.443, b: 0.443 } },
  { id: "mg-chapter-badge", name: "Chapter Number Badge", category: "Badges", archetype: "badge", previewArchetype: "badge-chapter", capcutReference: "CapCut Chapter Marker", defaultDurationSec: 2.5, previewAnim: "whip-right", sampleText: "01 / INTRO", fontSize: 0.044, posX: 0.18, posY: 0.86, bgWidth: 0.24, bgHeight: 0.075, cornerRadius: 0.12, accentBar: true, accentBarWidth: 0.01, accentBarHeight: 0.075 },
  { id: "mg-corner-stamp", name: "Corner Stamp Tag", category: "Badges", archetype: "badge", previewArchetype: "badge-stamp", capcutReference: "CapCut Editorial Corner Tag", defaultDurationSec: 3.0, previewAnim: "pop-title", sampleText: "RAW CUT", fontSize: 0.04, posX: 0.84, posY: 0.88, bgWidth: 0.2, bgHeight: 0.07, cornerRadius: 0.08, accentBar: true, accentBarWidth: 0.2, accentBarHeight: 0.006, accentBarX: 0.84, accentBarY: 0.845, accent: { r: 0.078, g: 0.722, b: 0.651 } },

  // Progress Bars (3)
  { id: "mg-progress-top", name: "Top Edge Progress Bar", category: "Progress Bars", archetype: "progress_bar", previewArchetype: "progress-top", capcutReference: "CapCut Top Timeline Bar", defaultDurationSec: 5.0, previewAnim: "progress-fill", sampleText: "TOP BAR", posY: 0.992, barHeight: 0.012, barWidth: 1.0, showTrack: true },
  { id: "mg-progress-bottom", name: "Bottom Accent Progress", category: "Progress Bars", archetype: "progress_bar", previewArchetype: "progress-bottom", capcutReference: "CapCut Lower Progress Line", defaultDurationSec: 5.0, previewAnim: "progress-fill", sampleText: "LOWER BAR", posY: 0.018, barHeight: 0.014, barWidth: 0.92, cornerRadius: 0.4, showTrack: true, accent: { r: 0.078, g: 0.722, b: 0.651 } },
  { id: "mg-progress-step", name: "Chapter Step Progress", category: "Progress Bars", archetype: "progress_bar", previewArchetype: "progress-step", capcutReference: "CapCut Chapter Meter", defaultDurationSec: 5.0, previewAnim: "progress-fill", sampleText: "STEP 02 / 04", posY: 0.08, barHeight: 0.02, barWidth: 0.78, cornerRadius: 0.45, showTrack: true, showLabel: true },
];

const manifestItems = [];

for (const spec of TRANSITION_SPECS) {
  const fileName = `${toSafeId(spec.name)}.setting`;
  const absPath = path.join(TRANSITION_DIR, fileName);
  fs.writeFileSync(absPath, buildTransitionSetting(spec), "utf8");
  manifestItems.push({
    id: spec.id,
    name: spec.name,
    module: "transition",
    category: spec.category,
    kind: "fusion_transition",
    format: ".setting",
    filePath: `library/transitions/${fileName}`,
    defaultDurationSec: spec.defaultDurationSec,
    defaultSfx: spec.defaultSfx,
    previewAnim: spec.previewAnim,
    capcutReference: spec.capcutReference,
    phase: 1,
  });
}

for (const spec of EFFECT_SPECS) {
  const fileName = `${toSafeId(spec.name)}.setting`;
  const absPath = path.join(EFFECTS_DIR, fileName);
  fs.writeFileSync(absPath, buildEffectSetting(spec), "utf8");
  manifestItems.push({
    id: spec.id,
    name: spec.name,
    module: "effect",
    category: spec.category,
    kind: "fusion_effect",
    format: ".setting",
    filePath: `library/effects/${fileName}`,
    defaultDurationSec: spec.defaultDurationSec,
    defaultSfx: "",
    previewAnim: spec.previewAnim,
    capcutReference: spec.capcutReference,
    phase: 1,
  });
}

for (const spec of MOTION_SPECS) {
  const fileName = `${toSafeId(spec.name)}.setting`;
  const absPath = path.join(MOTION_DIR, fileName);
  fs.writeFileSync(absPath, buildMotionSetting(spec), "utf8");
  manifestItems.push({
    id: spec.id,
    name: spec.name,
    module: "motion",
    category: spec.category,
    kind: "fusion_title",
    format: ".setting",
    filePath: `library/motion/${fileName}`,
    defaultDurationSec: spec.defaultDurationSec,
    defaultSfx: "",
    previewAnim: spec.previewAnim,
    previewArchetype: spec.previewArchetype,
    sampleText: spec.sampleText,
    subtitleText: spec.subtitleText || "",
    capcutReference: spec.capcutReference,
    phase: 2,
  });
}

// Scan local user overlays (.mp4, .mov, .webm)
const overlayExts = new Set([".mp4", ".mov", ".webm"]);
for (const entry of fs.readdirSync(OVERLAY_DIR)) {
  const ext = path.extname(entry).toLowerCase();
  if (!overlayExts.has(ext)) continue;
  const base = path.basename(entry, ext);
  const lower = base.toLowerCase();
  const blendMode = lower.includes("paper") || lower.includes("grunge") ? "Multiply" : "Screen";
  const category = lower.includes("burn") ? "Film Burn" : lower.includes("bokeh") ? "Bokeh" : lower.includes("paper") ? "Paper" : "Light Leak";
  manifestItems.push({
    id: `ov-${toSafeId(base).toLowerCase()}`,
    name: base.replace(/[-_]+/g, " "),
    module: "overlay",
    category,
    kind: "video_overlay",
    format: ext,
    filePath: `library/overlays/${entry}`,
    defaultDurationSec: 3.0,
    blendMode,
    previewAnim: "glare-flash",
    capcutReference: "User Overlay Asset",
    phase: 1,
  });
}

// Scan local user SFX (.wav, .mp3, .flac, .ogg)
const sfxExts = new Set([".wav", ".mp3", ".flac", ".ogg"]);
for (const entry of fs.readdirSync(SFX_DIR)) {
  const ext = path.extname(entry).toLowerCase();
  if (!sfxExts.has(ext)) continue;
  const base = path.basename(entry, ext);
  const lower = base.toLowerCase();
  const category = lower.includes("whoosh") || lower.includes("whip") ? "Whoosh" : lower.includes("hit") || lower.includes("boom") ? "Impact" : lower.includes("glitch") ? "Glitch" : "General";
  manifestItems.push({
    id: `sfx-${toSafeId(base).toLowerCase()}`,
    name: base.replace(/[-_]+/g, " "),
    module: "sfx",
    category,
    kind: "audio_sfx",
    format: ext,
    filePath: `library/sfx/${entry}`,
    defaultDurationSec: 1.0,
    impactOffsetSec: 0.2,
    previewAnim: "shake-hit",
    capcutReference: "User SFX Asset",
    phase: 1,
  });
}

const manifest = {
  plugin: "FlowFX Studio",
  version: "0.1.0",
  generatedAt: new Date().toISOString(),
  counts: {
    transition: TRANSITION_SPECS.length,
    effect: EFFECT_SPECS.length,
    motion: MOTION_SPECS.length,
    overlay: manifestItems.filter((i) => i.module === "overlay").length,
    sfx: manifestItems.filter((i) => i.module === "sfx").length,
  },
  items: manifestItems,
};

const manifestPath = path.join(LIBRARY_DIR, "manifest.json");
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");

console.log(
  `Generated ${manifest.counts.transition} transitions, ${manifest.counts.effect} effects, ${manifest.counts.motion} motion titles, ${manifest.counts.overlay} overlays, ${manifest.counts.sfx} SFX -> library/manifest.json`
);
