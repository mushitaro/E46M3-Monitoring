import { ANDROID } from './_cable.mjs';
import { cableDay } from './_cable-day.mjs';

/** The same day on the head unit (Android, 683×400): Chrome for Android reaches the cable's FTDI chip over WebUSB. */
export default {
    id: 'S44',
    title: 'ケーブルでつなぐ一日（ナビの Android、WebUSB）：接続 → 故障 → DATALOG → STOP → 保存 → 動かして STOP → 抜ける',
    story:
        'ナビ（Android）で PRACTICE を入れずに CONNECT を押す。USB の機器選びから FTDI のチップ、通信の部品を通り、模擬の車の値が画面に戻るまでを、画面の操作だけでたどる。' +
        '車の側の値を変え、画面の値が変わることを見る。送った電文は車の側で数える。実車と実物のケーブルは使わない。',
    phone: ANDROID,
    viewport: { width: 683, height: 400 },
    steps: cableDay('web-usb'),
};
