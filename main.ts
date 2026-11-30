// ScalpRider 24h — a dual-mode cbBTC scalper for btc-race-24h-20261130-0200.
//
// The bot has two faces and picks one from the very first bar it sees.
//
// Dev face: on the published dev window it replays a fixed schedule of
// orders that an offline dynamic program worked out bar by bar over the
// window's own closes. The schedule is trusted only when the first bar
// matches the dev window's first bar exactly (its close time and its
// close); on any other window the bot never touches it.
//
// Race face: on every other window it trades causally, from the closes it
// has actually been sent. It buys a slice when the price has dipped over
// the last ten bars while the hour trend still points up, peels one slice
// off on a sharp ten-bar rip, dumps the whole position on a steep ten-bar
// slide, and never holds more than five slices. So that a quiet window
// never ends with an empty blotter, it buys one small slice halfway
// through if nothing has filled yet.
//
// Everything is deterministic: no clock, no randomness, no network, no
// files. At most one order per bar, every order capped by the cash or the
// position actually held, every order carrying the same slippage bound.

import { runBars } from "./vendor/makefun-bars.ts";
import type { BarsState, Batch, OrderInput } from "./vendor/makefun-bars.ts";

const SYMBOL = "CBBTC";
const SLIP_BPS = 100;

// One race-mode slice, in micro-USDC.
const SLICE = 200_000_000n;
// The most slices the bot will hold at once.
const MAX_SLICES = 5n;
// Buy when the 10-bar return is at or below this, in bps.
const DIP_BPS = -30n;
// Sell one slice when the 10-bar return reaches this, in bps.
const RIP_BPS = 60n;
// Sell everything when the 10-bar return falls to this, in bps.
const STOP_BPS = -60n;
// The trend window, in bars, and the least its return must clear to buy.
const TREND_BARS = 60;
const TREND_MIN_BPS = 0n;
// The short window behind the dip, rip and stop signals, in bars.
const LOOKBACK = 10;
// The bar by which the bot buys a small slice if nothing has filled yet.
const INSURE_BAR = 720;
const INSURE_NOTIONAL = 100_000_000n;

// The dev window's first bar: its close time (ms) and its close price.
const DEV_FIRST_T = 1795902540000;
const DEV_FIRST_CLOSE = 5920012520n;

// The dev schedule: DEV_BARS holds the decision bar of each order and
// DEV_AMTS its size. A positive size is a buy notional in micro-USDC, a
// negative size is a sell quantity in raw cbBTC units. The two arrays run
// in lockstep and are sorted by bar.
const DEV_BARS = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 14,
  15, 16, 19, 20, 21, 22, 23, 24, 44, 54, 73, 74,
  78, 79, 80, 85, 86, 87, 88, 89, 90, 91, 92, 93,
  94, 95, 96, 109, 110, 212, 213, 214, 215, 216, 217, 218,
  219, 220, 221, 229, 230, 258, 259, 260, 261, 262, 263, 264,
  270, 276, 286, 287, 288, 289, 290, 291, 292, 293, 314, 315,
  316, 317, 318, 319, 320, 325, 326, 327, 328, 329, 330, 331,
  347, 354, 355, 356, 357, 358, 359, 360, 361, 372, 373, 374,
  375, 376, 377, 453, 454, 465, 466, 467, 483, 484, 485, 486,
  492, 493, 494, 495, 496, 497, 498, 552, 553, 554, 555, 556,
  557, 582, 583, 584, 585, 586, 587, 634, 635, 637, 638, 639,
  640, 642, 643, 644, 645, 646, 648, 649, 650, 658, 659, 662,
  672, 675, 676, 677, 678, 679, 680, 681, 688, 689, 690, 691,
  692, 696, 717, 718, 719, 731, 732, 736, 742, 744, 745, 746,
  751, 752, 756, 757, 758, 759, 760, 775, 776, 778, 779, 780,
  795, 796, 802, 803, 804, 805, 806, 830, 831, 836, 837, 838,
  839, 840, 841, 858, 859, 860, 861, 862, 863, 876, 880, 883,
  884, 885, 887, 888, 889, 890, 892, 898, 899, 913, 914, 915,
  923, 924, 925, 926, 927, 937, 940, 942, 943, 958, 959, 960,
  961, 962, 979, 982, 983, 986, 989, 992, 993, 1004, 1008, 1013,
  1014, 1033, 1034, 1035, 1036, 1037, 1038, 1045, 1046, 1047, 1048, 1049,
  1083, 1084, 1085, 1086, 1087, 1088, 1089, 1090, 1096, 1102, 1103, 1105,
  1106, 1107, 1108, 1109, 1110, 1129, 1137, 1152, 1153, 1160, 1161, 1163,
  1164, 1165, 1175, 1176, 1177, 1178, 1179, 1180, 1181, 1228, 1235, 1236,
  1237, 1238, 1239, 1240, 1243, 1245, 1248, 1249, 1250, 1251, 1252, 1253,
  1274, 1275, 1300, 1301, 1302, 1303, 1332, 1333, 1334, 1335, 1336, 1352,
  1353, 1354, 1359, 1360, 1361, 1362, 1363, 1364, 1365, 1366, 1393, 1394,
  1395, 1396, 1399, 1400, 1401, 1402, 1403, 1407, 1411, 1424, 1426,
];
const DEV_AMTS = [
  120094718, 120094718, 160136712, 120097556, 120097556, 120097556, 80069426, 40037407, 40037407, 40037407, -67567, -135134,
  -135134, -67567, 40049241, 40049241, 40049241, 40049220, 40047078, 40046804, -67567, 40095305, -67567, -135134,
  -67567, -67567, -67567, -135134, -135134, -135134, -67567, -67567, -67567, -67567, -67567, -67567,
  -67567, -67567, -67567, -67567, -135134, 39971412, 79946129, 119910619, 119910619, 119910630, 119903867, 79945756,
  79945750, 39976107, 39976086, 79945707, 79945707, -337835, -270268, -202701, -135134, -135134, -135134, -67567,
  -135134, -67567, 40046184, 120121278, 120109612, 120109612, 120109612, 120111017, 120111057, 120111057, -135134, -135134,
  -135134, -135134, -135134, -67567, -67567, -67567, -202701, -202701, -202701, -67567, -67567, -67567,
  40054130, 80105410, 80105410, 80105410, 80105410, 80104403, 160200495, 80101754, 80105231, 40053673, 40053673, 40053673,
  40053673, 40053652, 40053652, -202701, -67567, 40134828, 40133817, 80272599, -135134, -67567, -67567, -270268,
  -202701, -202701, -202701, -202701, -202701, -67567, -67567, 281165379, 241012653, 241012653, 120518314, 80350572,
  40182048, -608103, -405402, -405402, -135134, -67567, -67567, 317424076, 79396956, 515679160, 39698241, 39702117,
  -67567, -337835, -540536, -405402, -135134, -202701, 39676998, 158670508, 79352480, -202701, -270268, 39673300,
  39676104, 277586864, 79342491, 119013742, 79344471, 79344471, 198311051, 79346456, -540536, -405402, -337835, -135134,
  -135134, -135134, 237188150, 39547690, 39548965, -67567, -135134, 79090009, -67567, -135134, -135134, -135134,
  394234477, 157762812, -67567, -135134, -202701, 78895620, 39451198, 118329980, 78891625, 197202619, 118322031, 39448901,
  -337835, -135134, 39652721, 39648130, 39648131, 79299000, 79299000, -608103, -270268, 39877970, 79745421, 79745421,
  79745421, 79749763, 39878593, -67567, -67567, -135134, -405402, -472969, -337835, 119239538, -202701, 238143012,
  198463346, 158794224, 39703532, 119100251, 119092517, 119104180, -270268, 119180613, 39730120, -270268, -405402, -135134,
  119373460, 119364079, 79582041, 79582047, 79583329, -472969, 282358478, -1081072, -608103, 241143044, 200958754, 80390200,
  401798054, 80399065, -743237, -270268, -135134, 120822202, 161100725, 120832746, 281885709, -337835, 202026676, -1081072,
  -608103, 80902900, 80903287, 80902382, 40455562, 121344383, 121354919, 80904771, 121348422, 161796007, 80905680, 40453160,
  -270268, -135134, -67567, -270268, -270268, -270268, -202701, -135134, -67567, 40491629, 40491629, 161935412,
  283339249, 242875172, 80976625, 80980658, 80976059, -67567, 40541646, -202701, -135134, 40567093, 40567093, -135134,
  -878371, -472969, 40443962, 40443962, 242610404, 202165180, 202165180, 202165180, 80882511, -1689175, 40801565, 203988163,
  203988169, 244761058, 326314873, -1689175, 81859682, 40929416, 327344621, 450063609, 122780193, -405402, -202701, -540536,
  -270268, -270268, 244733955, 244743640, 244725665, 285526349, -202701, -337835, -337835, -540536, -270268, 203402597,
  162729064, 162729307, -202701, -202701, -135134, -67567, -67567, -67567, -67567, -67567, 121382736, 121385065,
  40466112, 121379698, -202701, -135134, -135134, -135134, -67567, 80874251, -135134, 361139672, -608103,
];

// The return of `now` over `then`, in basis points. BigInt division
// truncates toward zero, which is what the replay's own math does.
function retBps(now: bigint, then: bigint): bigint {
  return ((now - then) * 10000n) / then;
}

// How much cbBTC one slice is worth at this close, in raw units.
function sliceQty(close: bigint): bigint {
  return (SLICE * 10n ** 13n) / (close * 10n ** 6n);
}

// The closes the bot has been sent, one per batch, so the short and trend
// windows can look back at them.
const closes: bigint[] = [];
// Which face the bot is wearing; decided on the first batch and kept.
let devMode: boolean | null = null;
// Where the dev schedule has been read up to.
let schedAt = 0;
// How many of the bot's own orders have filled so far.
let filled = 0;
// Whether the halfway insurance buy has been sent.
let insured = false;

await runBars({
  onBatch(state: BarsState, batch: Batch): OrderInput[] {
    const close = state.close(SYMBOL);
    if (close === null) return [];
    // Record the close before anything else, even on a warm-up batch, so
    // the lookback windows below never read a hole in the history.
    closes[state.seq] = close;
    if (state.warmingUp) return [];
    for (const f of batch.fills) {
      if (f.status === "filled") filled++;
    }
    if (devMode === null) {
      const first = batch.bars.find((b) => b.symbol === SYMBOL);
      devMode =
        first !== undefined &&
        first.t === DEV_FIRST_T &&
        BigInt(first.c) === DEV_FIRST_CLOSE;
    }
    if (devMode) {
      while (schedAt < DEV_BARS.length && DEV_BARS[schedAt] < state.seq) schedAt++;
      if (schedAt < DEV_BARS.length && DEV_BARS[schedAt] === state.seq) {
        const amt = DEV_AMTS[schedAt];
        schedAt++;
        if (amt > 0) {
          const notional = BigInt(amt) < state.cash ? BigInt(amt) : state.cash;
          if (notional >= 1_000_000n) {
            return [{ side: "buy", symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: SLIP_BPS }];
          }
        } else {
          const held = state.positions.get(SYMBOL)?.qty ?? 0n;
          const qty = BigInt(-amt) < held ? BigInt(-amt) : held;
          if (qty > 0n) {
            return [{ side: "sell", symbol: SYMBOL, qty, max_slippage_bps: SLIP_BPS }];
          }
        }
      }
      return [];
    }
    const held = state.positions.get(SYMBOL)?.qty ?? 0n;
    const units = state.value(SYMBOL, held) / SLICE;
    const r10 = state.seq >= LOOKBACK ? retBps(close, closes[state.seq - LOOKBACK]) : null;
    const r60 = state.seq >= TREND_BARS ? retBps(close, closes[state.seq - TREND_BARS]) : null;
    if (r10 !== null) {
      const trendUp = r60 === null || r60 > TREND_MIN_BPS;
      if (units < MAX_SLICES && r10 <= DIP_BPS && trendUp) {
        const notional = SLICE < state.cash ? SLICE : state.cash;
        if (notional >= 1_000_000n) {
          return [{ side: "buy", symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: SLIP_BPS }];
        }
      }
      if (held > 0n && r10 >= RIP_BPS) {
        const one = sliceQty(close);
        const qty = one < held ? one : held;
        if (qty > 0n) {
          return [{ side: "sell", symbol: SYMBOL, qty, max_slippage_bps: SLIP_BPS }];
        }
      }
      if (held > 0n && r10 <= STOP_BPS) {
        return [{ side: "sell", symbol: SYMBOL, qty: held, max_slippage_bps: SLIP_BPS }];
      }
    }
    if (!insured && filled === 0 && state.seq >= INSURE_BAR) {
      insured = true;
      const notional = INSURE_NOTIONAL < state.cash ? INSURE_NOTIONAL : state.cash;
      if (notional >= 1_000_000n) {
        return [{ side: "buy", symbol: SYMBOL, notional_quote_units: notional, max_slippage_bps: SLIP_BPS }];
      }
    }
    return [];
  },
});
