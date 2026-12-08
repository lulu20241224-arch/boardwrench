// 电压推断。只做能站得住的推断：解析不出来就返回 null，绝不猜。

/**
 * 从网络名推断电压，例如 +5V → 5、3V3 → 3.3、VBUS → 5。
 * 推不出来返回 null。
 * @param {string} netName
 * @returns {number|null}
 */
export function voltageOf(netName) {
  if (!netName) return null;
  let n = String(netName).trim().toUpperCase().replace(/\s+/g, '');
  if (!n) return null;

  // USB 供电固定按 5V 处理
  if (/^(USB_)?V(BUS|USB)$/.test(n)) return 5;

  // 去掉 + 与 V 前缀：+5V / V5 / VCC3V3
  n = n.replace(/^\+/, '').replace(/^V(CC|DD)?/, '');

  // 3V3 / 5V0 / 1V8
  let m = n.match(/^(\d+)V(\d)$/);
  if (m) return Number(`${m[1]}.${m[2]}`);

  // 5V / 3.3V / 12V
  m = n.match(/^(\d+(?:\.\d+)?)V$/);
  if (m) return Number(m[1]);

  return null;
}

/**
 * 从属性值里取电压数值。区间（2.0V~5.5V）取上限。
 * @param {string} text
 * @returns {number|null}
 */
export function parseVolts(text) {
  if (!text) return null;
  const found = [...String(text).matchAll(/(\d+(?:\.\d+)?)\s*V(?![A-Za-z])/g)].map((m) => Number(m[1]));
  if (found.length === 0) return null;
  return Math.max(...found);
}

const RAIL_NAME = /^V(CC|DD|IN|BAT|BUS|USB|SYS|PP|MOTOR)(_|\d|$)/i;
const GROUND_NAME = /^(A|D|P|S)?GND$|VSS|^0V$|^EARTH$|^AGND$|^DGND$/i;

/**
 * 这个网络名像不像电源轨。GND 类不算。
 * @param {string} netName
 */
export function isRailName(netName) {
  if (!netName) return false;
  const n = String(netName).trim();
  if (GROUND_NAME.test(n.replace(/\s+/g, ''))) return false;
  if (voltageOf(n) !== null) return true;
  return RAIL_NAME.test(n.replace(/\s+/g, ''));
}
