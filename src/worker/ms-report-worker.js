// Background worker for HRMS report files (mzML, mzXML, CSV, Excel…): a 200 MB data file takes
// seconds to read, which would freeze the SI Project tab on the main thread.
import '../old-webkit';
import { readReportBytes } from '../si/ms-reports';
const scope = self;
scope.onmessage = (e) => {
    const { id, bytes, name } = e.data;
    scope.postMessage({ id, data: readReportBytes(bytes, name) });
};
