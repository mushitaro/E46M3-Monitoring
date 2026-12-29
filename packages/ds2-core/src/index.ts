/**
 * @tsunagi/ds2-core — ECU-agnostic BMW DS2 protocol core.
 *
 * The link (exchanges, repeats, the gate before every send), the logins and the
 * memory reads are not here any more: `packages/monitoring-engine/src/link/carLink.ts`
 * runs them on `src/mate` and `src/ds2-next`. What is left:
 *
 *   codec      frame, echo, blockDecoder, and the errors the screens name.
 *              No I/O, no DOM, no framework.
 *   transport  owns the port and a read buffer. The app opens its cable through
 *              `src/link/cable.ts` instead; these stay for the copies that use them.
 *   simulator  the made-up car the tests and PRACTICE talk to.
 *
 * The comments in this package are the specification. They record measurements
 * taken on a real vehicle, corrections to earlier conclusions, hypotheses that
 * were tested and rejected, and the specific incident behind each guard.
 * Several of these guards were removed once already, on reasoning the files now
 * record as wrong. Do not strip them.
 */

export {
    Ds2Address,
    Ds2Control,
    Ds2Status,
    DS2_MIN_FRAME_LENGTH,
    DS2_MAX_FRAME_LENGTH,
    buildDs2Frame,
    parseDs2Frame,
    ds2Checksum,
    isPositiveResponse,
    frameToBytes,
    describeStatus,
    toHex,
    type Ds2Frame,
    type Ds2AddressValue,
} from './frame.ts';

export {
    classifyEchoMismatch,
    ELECTRICAL_FAULT_CHECKLIST,
    type EchoMismatchAnalysis,
} from './echo.ts';

export {
    decodeField,
    readRaw,
    byteLength,
    minPayloadLength,
    type FieldDef,
    type FieldFormat,
} from './blockDecoder.ts';

export { Ds2Error, isDs2Error, type Ds2ErrorCode, type Ds2ErrorKind } from './errors.ts';

export {
    WebSerialTransport,
    RX_BUFFER_BYTES,
    DS2_SERIAL_DEFAULTS,
    type TransportOptions,
} from './transport.ts';

export type { Ds2ByteTransport } from './byteTransport.ts';

export {
    WebUsbFtdiTransport,
    FtdiLineError,
    FTDI_DATA_8E1_TX_BREAK,
    FTDI_VENDOR_ID,
} from './webUsbFtdiTransport.ts';

export {
    createDs2Transport,
    detectTransportKind,
    readTransportEnv,
    isAndroidPlatform,
    latencyTimerOf,
    type TransportKind,
    type TransportEnv,
} from './transportSelect.ts';

export { isWebUsbSupported, getUsb } from './webUsbTypes.ts';
export type { USBDevice, USBLike, USBConnectionEvent } from './webUsbTypes.ts';

export { isWebSerialSupported, getSerial } from './webSerialTypes.ts';
export type {
    SerialPortLike,
    SerialLike,
    SerialOptions,
    SerialOutputSignals,
    SerialPortInfo,
    SerialPortFilter,
} from './webSerialTypes.ts';

export type { LinkTiming } from './timing.ts';

// Test-time only, but exported so the app's own integration tests can drive the
// real stack too. Simulating the DEVICE beats mocking the link.
export {
    SimulatedEcu,
    SimulatedBus,
    SimulatedSerialPort,
    simulatedPort,
    simulatedFtdiEcu,
    type ExchangeBehavior,
    type SimulatedEcuOptions,
    type SimulatedDevice,
    type TraceEntry,
} from './simulator.ts';

// The FTDI bench, for the same reason: the packet framing is the part of the WebUSB backend that
// cannot be checked by reading it.
export {
    SimulatedFtdiDevice,
    SimulatedUsb,
    type SimulatedFtdiOptions,
    type ControlRecord,
} from './ftdiSimulator.ts';
