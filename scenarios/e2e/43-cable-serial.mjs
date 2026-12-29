import { cableDay } from './_cable-day.mjs';

/** The owner's day with the cable, on a computer: Chrome's own serial-port chooser, then Web Serial. */
export default {
    id: 'S43',
    title: 'ケーブルでつなぐ一日（パソコン、Web Serial）：接続 → 故障 → DATALOG → STOP → 保存 → 動かして STOP → 抜ける',
    story:
        'PRACTICE を入れずに CONNECT を押す。ブラウザのケーブル選びから通信の部品を通り、模擬の車の値が画面に戻るまでを、画面の操作だけでたどる。' +
        '車の側の値を変え、画面の値が変わることを見る。送った電文は車の側で数える。実車と実物のケーブルは使わない。',
    steps: cableDay('web-serial'),
};
