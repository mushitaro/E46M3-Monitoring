/**
 * What an adjustment sets, and the module's own read that says it now (canvas G: beside 「舵角センサの 0 点を
 * 合わせる」, 「ズレ [値]°」 from STATUS_SENSOREN_OFFSET). By the module's job names; a job not here has
 * no such read, and MULTI shows what its own row last read instead.
 */
export interface Measured {
    job: string;
    result: string;
    part: { ja: string; en: string };
}

export const MEASURED: Readonly<Record<string, Readonly<Record<string, Measured>>>> = {
    dsc_mk60: {
        LENKWINKEL_DSC_ABGLEICHEN: { job: 'STATUS_SENSOREN_OFFSET', result: 'STAT_OFFSET_LENKWINKEL_WERT', part: { ja: '舵角センサ', en: 'Steering angle sensor' } },
        DRUCKSENSOR_DSC_ABGLEICHEN: { job: 'STATUS_SENSOREN_OFFSET', result: 'STAT_OFFSET_DRUCKSENSOR_1_WERT', part: { ja: 'ブレーキ圧センサ', en: 'Brake pressure sensor' } },
        QUERBESCHLEUNIGUNG_DSC_ABGLEICHEN: { job: 'STATUS_SENSOREN_OFFSET', result: 'STAT_OFFSET_QUERBESCHLEUNIGUNG_WERT', part: { ja: '横加速度センサ', en: 'Lateral acceleration sensor' } },
    },
};
