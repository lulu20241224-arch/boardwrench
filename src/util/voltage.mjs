// 电压推断。只做能站得住的推断：解析不出来就返回 null，绝不猜。

/**
 * 从网络名推断电压，例如 +5V → 5、3V3 → 3.3、VBUS → 5、VCC_5V → 5。
 * 推不出来返回 null。绝不猜：`PA9`、`SDA` 这类信号名不能当成电压。
 * @param {string} netName
 * @returns {number|null}
 */
export function voltageOf(netName) {
  if (!netName) return null;
  let n = String(netName).trim().toUpperCase().replace(/\s+/g, '');
  if (!n) return null;

  // USB 供电固定按 5V 处理
  if (/^(USB_)?V(BUS|USB)$/.test(n)) return 5;

  // 去掉 + 与常见的电源前缀/分隔符：+5V、VCC_5V、VDD_3V3、VIN_12V、P3V3、VCC3.3、VCC-5V
  n = n.replace(/^\+/, '');
  const startsWithV = n.startsWith('V');
  // 长前缀在前：AVDD 不能被 A 截断，VCC 不能被 V 截断
  const PREFIXES = ['VCC', 'VDD', 'VIN', 'VOUT', 'VBAT', 'VSYS', 'VREF', 'AVDD', 'DVDD', 'PVDD', 'SYS', 'V', 'P', 'D', 'A'];
  for (const p of PREFIXES) {
    if (n.startsWith(p)) {
      n = n.slice(p.length).replace(/^[_\-.]+/, '');
      break;
    }
  }
  if (!n) return null;

  // V5 / VCC3.3 这类去完前缀只剩数字的写法。
  // 只对 V 开头的名字生效：P1 / D3 这种位号不能被当成 1V / 3V。
  let m = startsWithV ? n.match(/^(\d+(?:\.\d+)?)$/) : null;
  if (m) return Number(m[1]);

  // 3V3 / 5V0 / 1V8（允许 3V3_D 这类域后缀）
  m = n.match(/^(\d+)V(\d)[A-Z_]*$/);
  if (m) return Number(`${m[1]}.${m[2]}`);

  // 5V / 3.3V / 12V / 3.3VA / 5V_USB
  m = n.match(/^(\d+(?:\.\d+)?)V[A-Z_]*$/);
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

const RAIL_NAME = /^V(CC|DD|IN|BAT|BUS|USB|SYS|PP|MOTOR)($|_|\d)/i;
const ANALOG_RAIL = /^(A|D|P|AV|DV|PV)(VCC|VDD|VREF|VIN|3V3|5V)/i;
const GROUND_NAME = /^(A|D|P|S)?GND$|^VSS$|VSSA|VSSD|^0V$|^EARTH$|^AGND$|^DGND$/i;

/**
 * 这个网络名像不像电源轨。GND 类不算。
 * @param {string} netName
 */
export function isRailName(netName) {
  if (!netName) return false;
  const n = String(netName).trim();
  if (GROUND_NAME.test(n.replace(/\s+/g, ''))) return false;
  // 信号名里带 V 不代表是电源（PA9 / SDA / SCL / TXD）
  // 带数字的 P 前缀只排除 P1 / PA9 这类端口名，P3V3 / P12V 仍算电源轨
  if (/^(P[A-Z]?\d+(?!.*V)|SDA|SCL|TXD|RXD|D[+-]|SW|EN|NRST|RESET)/i.test(n.replace(/\s+/g, ''))) return false;
  if (voltageOf(n) !== null) return true;
  if (ANALOG_RAIL.test(n.replace(/\s+/g, ''))) return true;
  return RAIL_NAME.test(n.replace(/\s+/g, ''));
}
