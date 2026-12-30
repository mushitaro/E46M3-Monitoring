import { ANDROID } from './_cable.mjs';
import { cableFailures } from './_cable-failures.mjs';

export default {
    id: 'S46',
    title: '通信の失敗が画面の言葉になるまで（ナビの Android、WebUSB）',
    story:
        'PRACTICE を入れずにつなぎ、ケーブルを選ばない・車が答えない・断る・忙しい・短い答え・ケーブルが抜ける、を一つずつ起こす。' +
        'どれも画面に理由が出て、直れば次の READ で車の故障がまた出る。実車と実物のケーブルは使わない。',
    phone: ANDROID,
    viewport: { width: 683, height: 400 },
    steps: cableFailures('web-usb'),
};
