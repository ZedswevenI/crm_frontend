import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { Chart, registerables } from 'chart.js';
import { BredcrumpService } from '../../../../service/bredcrump/bredcrump.service';
import { CommonapiService } from '../../../../service/commonapi/commonapi.service';
import { AlertService } from '../../../../service/alert/alert.service';
import { ExcelExportService, ExportColumn } from '../../../../service/excel-export/excel-export.service';
import { REGISTRATION_EXPORT_FIELD_GROUPS } from './admission-registration-export-fields';
import { ENROLLMENT_EXPORT_FIELD_GROUPS } from './admission-enrollment-export-fields';

Chart.register(...registerables);

type ReportType = 'registration' | 'enrollment' | 'snj' | 'analysis';

const SNJ_COLUMNS: ExportColumn[] = [
  { key: 'registrationNumber', label: 'Registration Number' },
  { key: 'name', label: 'Name' },
  { key: 'email', label: 'Email' },
  { key: 'mobileNo', label: 'Mobile No' },
  { key: 'city', label: 'City' },
  { key: 'testDate', label: 'Test Date', date: true },
  { key: 'testCity', label: 'Test City' },
  { key: 'programOffered1', label: 'Program Offered 1' },
  { key: 'programOffered2', label: 'Program Offered 2' },
  { key: 'normalizedScore', label: 'Normalized Score' },
  { key: 'normalizedPercentage', label: 'Normalized %' },
  { key: 'normalizedRank', label: 'Normalized Rank' },
  { key: 'testResultStatus', label: 'Result Status' },
];

@Component({
  selector: 'app-admissionreports',
  standalone: false,
  templateUrl: './admissionreports.component.html',
  styleUrl: './admissionreports.component.scss',
})
export class AdmissionreportsComponent implements OnInit, AfterViewInit, OnDestroy {
  reportType: ReportType = 'registration';
  @ViewChild('paneAnchor', { static: true }) paneAnchor!: ElementRef<HTMLElement>;
  entiId = localStorage.getItem('tenantId');

  // ---------------- Registration ----------------
  registrationFilter = {
    testDateFrom: '',
    testDateTo: '',
    programCode: '',
    programOffered1: '',
    testCity: '',
    testCentre: '',
    centerCode: '',
    testResultStatus: '',
  };
  registrationFilterOptions = {
    programCode: [] as string[],
    programOffered: [] as string[],
    testCity: [] as string[],
    testCentre: [] as string[],
    centerCode: [] as string[],
    testResultStatus: [] as string[],
  };
  registrationFieldGroups = REGISTRATION_EXPORT_FIELD_GROUPS;
  showRegistrationPicker = false;
  registrationExporting = false;

  // ---------------- Enrollment ----------------
  // Static list: 2025 up to next year. "Next year" rolls over on 15 March
  // (e.g. 2025–2027 until 14 Mar 2027, then 2025–2028).
  courseStartYearOptions: number[] = (() => {
    const now = new Date();
    const y = now.getFullYear();
    const last = now >= new Date(y, 2, 15) ? y + 1 : y;
    const years: number[] = [];
    for (let i = 2025; i <= last; i++) years.push(i);
    return years;
  })();
  enrollmentFilter = {
    courseStartYear: null as number | null,
    programId: '',
    centerId: '',
    batchId: '',
    academicYear: '',
    includeInactive: false,
  };
  enrollmentFilterOptions = {
    programs: [] as { programId: string; programName: string; programCode: string | null }[],
    centers: [] as { centerId: string; centerName: string; centerCode: string | null }[],
    batches: [] as { batchId: string; batchCode: string; batchName: string; programId: string; centerId: string }[],
    academicYears: [] as string[],
  };
  private enrollmentFilterOptionsLoaded = false;
  enrollmentFieldGroups = ENROLLMENT_EXPORT_FIELD_GROUPS;
  showEnrollmentPicker = false;
  enrollmentExporting = false;

  // ---------------- SNJ ----------------
  snjFilter = {
    testDateFrom: '',
    testDateTo: '',
    programCode: '',
    programOffered1: '',
  };
  snjLoading = false;
  snjSummary: { totalSelected: number; joined: number; notJoined: number } | null = null;
  snjRows: any[] = [];

  // ---------------- Analysis ----------------
  analysisFilter = {
    testDateFrom: '',
    testDateTo: '',
    programCode: '',
    testCity: '',
    centerCode: '',
  };
  analysisLoading = false;
  analysisData: {
    funnel: { registered: number; appeared: number; selected: number; confirmed: number; enrolled: number };
    resultCategories: { _id: string | null; count: number; selected: number }[];
    monthly: { _id: string | null; registered: number; appeared: number; selected: number }[];
    classWise: { _id: string | null; registered: number; appeared: number; selected: number }[];
    waivers: { _id: number; count: number }[];
    geography: { _id: string; registered: number; appeared: number; selected: number; confirmed: number; enrolled: number }[];
    programWise: { program: string | null; registered: number; appeared: number; selected: number; confirmed: number; enrolled: number }[];
  } | null = null;
  analysisHighlights: { icon: string; title: string; text: string }[] = [];

  private analysisCharts: Chart[] = [];

  constructor(
    private breadcrumb: BredcrumpService,
    private api: CommonapiService,
    private alert: AlertService,
    private excelExport: ExcelExportService,
    private cdr: ChangeDetectorRef,
  ) {
    this.breadcrumb.set([{ label: 'Admissions & Fees' }, { label: 'Admission' }, { label: 'Reports' }]);
  }

  ngOnInit(): void {
    this.loadRegistrationFilterOptions();
  }

  ngAfterViewInit(): void {
    this.updatePaneHeight();
  }

  // Sizes the filter + result panes to the space left in the window, so only the
  // result pane scrolls and the filters, tabs and page header stay in place.
  @HostListener('window:resize')
  updatePaneHeight(): void {
    const anchor = this.paneAnchor?.nativeElement;
    if (!anchor) return;
    const top = anchor.getBoundingClientRect().top + window.scrollY;
    const footer = (document.querySelector('app-footer') as HTMLElement | null)?.offsetHeight || 0;
    // 56px = card padding + card margin + page padding below the panes.
    const height = Math.max(360, window.innerHeight - top - footer - 56);
    (anchor.parentElement as HTMLElement).style.setProperty('--report-pane-height', `${height}px`);
  }

  ngOnDestroy(): void {
    this.destroyAnalysisCharts();
  }

  setReport(type: ReportType): void {
    this.reportType = type;
    if (type === 'enrollment' && !this.enrollmentFilterOptionsLoaded) this.loadEnrollmentFilterOptions();
  }

  private toEpochMs(dateStr: string): number | undefined {
    if (!dateStr) return undefined;
    const t = new Date(dateStr).getTime();
    return isNaN(t) ? undefined : t;
  }

  // ===================== Registration =====================

  private loadRegistrationFilterOptions(): void {
    this.api
      .fetchData({ entiId: this.entiId }, 'reports/admission', 'registration/filters')
      .subscribe({
        next: (res: any) => {
          const d = res?.data;
          if (!res?.status || !d) return;
          const list = (v: any): string[] => (Array.isArray(v) ? v : []);
          this.registrationFilterOptions = {
            programCode: list(d.programCode),
            programOffered: list(d.programOffered),
            testCity: list(d.testCity),
            testCentre: list(d.testCentre),
            centerCode: list(d.centerCode),
            testResultStatus: list(d.testResultStatus),
          };
        },
        error: (err) =>
          this.alert.error(err?.error?.message || 'Failed to load filter options'),
      });
  }

  openRegistrationPicker(): void {
    this.showRegistrationPicker = true;
  }

  closeRegistrationPicker(): void {
    this.showRegistrationPicker = false;
  }

  resetRegistrationFilter(): void {
    this.registrationFilter = {
      testDateFrom: '',
      testDateTo: '',
      programCode: '',
      programOffered1: '',
      testCity: '',
      testCentre: '',
      centerCode: '',
      testResultStatus: '',
    };
  }

  onRegistrationExportFields(fields: string[]): void {
    const f = this.registrationFilter;
    const body: any = { tenantId: this.entiId, fields };
    const testDateFrom = this.toEpochMs(f.testDateFrom);
    const testDateTo = this.toEpochMs(f.testDateTo);
    if (testDateFrom) body.testDateFrom = testDateFrom;
    if (testDateTo) body.testDateTo = testDateTo;
    if (f.programCode) body.programCode = f.programCode;
    if (f.programOffered1) body.programOffered1 = f.programOffered1;
    if (f.testCity) body.testCity = f.testCity;
    if (f.testCentre) body.testCentre = f.testCentre;
    if (f.centerCode) body.centerCode = f.centerCode;
    if (f.testResultStatus) body.testResultStatus = f.testResultStatus;

    this.registrationExporting = true;
    this.api.fetchData(body, 'reports/admission', 'registration').subscribe({
      next: (res: any) => {
        this.registrationExporting = false;
        if (!res?.status) {
          this.alert.error(res?.message || 'Failed to load registration report');
          return;
        }
        const rows = Array.isArray(res?.data) ? res.data : [];
        const columns = this.registrationFieldGroups
          .flatMap((g) => g.fields)
          .filter((fld) => fields.includes(fld.key));
        this.excelExport.exportRows(
          rows,
          columns,
          `Registration_Report_${new Date().toISOString().slice(0, 10)}.xlsx`,
        );
        this.showRegistrationPicker = false;
        this.alert.success(`Exported ${rows.length} record(s)`);
      },
      error: (err: any) => {
        this.registrationExporting = false;
        this.alert.error(err?.error?.message || 'Failed to load registration report');
      },
    });
  }

  // ===================== Enrollment =====================

  private loadEnrollmentFilterOptions(): void {
    this.enrollmentFilterOptionsLoaded = true;
    this.api
      .fetchData({ entiId: this.entiId }, 'reports/admission', 'enrollment/filters')
      .subscribe({
        next: (res: any) => {
          const d = res?.data;
          if (!res?.status || !d) return;
          const list = (v: any): any[] => (Array.isArray(v) ? v : []);
          this.enrollmentFilterOptions = {
            programs: list(d.programs),
            centers: list(d.centers),
            batches: list(d.batches),
            academicYears: list(d.academicYears),
          };
        },
        error: (err) => {
          this.enrollmentFilterOptionsLoaded = false;
          this.alert.error(err?.error?.message || 'Failed to load filter options');
        },
      });
  }

  // Batches narrowed to the chosen program / center.
  get enrollmentBatchOptions() {
    const f = this.enrollmentFilter;
    return this.enrollmentFilterOptions.batches.filter(
      (b) => (!f.programId || b.programId === f.programId) && (!f.centerId || b.centerId === f.centerId),
    );
  }

  // Clears the batch if it no longer belongs to the chosen program / center.
  onEnrollmentProgramOrCenterChange(): void {
    const f = this.enrollmentFilter;
    if (f.batchId && !this.enrollmentBatchOptions.some((b) => b.batchId === f.batchId)) f.batchId = '';
  }

  openEnrollmentPicker(): void {
    if (!this.enrollmentFilter.courseStartYear) {
      this.alert.error('Course Start Year is required');
      return;
    }
    this.showEnrollmentPicker = true;
  }

  closeEnrollmentPicker(): void {
    this.showEnrollmentPicker = false;
  }

  resetEnrollmentFilter(): void {
    this.enrollmentFilter = {
      courseStartYear: null,
      programId: '',
      centerId: '',
      batchId: '',
      academicYear: '',
      includeInactive: false,
    };
  }

  onEnrollmentExportFields(fields: string[]): void {
    const f = this.enrollmentFilter;
    const body: any = {
      tenantId: this.entiId,
      courseStartYear: Number(f.courseStartYear),
      fields,
    };
    if (f.programId) body.programId = f.programId;
    if (f.centerId) body.centerId = f.centerId;
    if (f.batchId) body.batchId = f.batchId;
    if (f.academicYear) body.academicYear = f.academicYear;
    if (f.includeInactive) body.includeInactive = true;

    this.enrollmentExporting = true;
    this.api.fetchData(body, 'reports/admission', 'enrollment').subscribe({
      next: (res: any) => {
        this.enrollmentExporting = false;
        if (!res?.status) {
          this.alert.error(res?.message || 'Failed to load enrollment report');
          return;
        }
        const rows = Array.isArray(res?.data) ? res.data : [];
        const columns = this.enrollmentFieldGroups
          .flatMap((g) => g.fields)
          .filter((fld) => fields.includes(fld.key));
        this.excelExport.exportRows(
          rows,
          columns,
          `Enrollment_Report_${f.courseStartYear}_${new Date().toISOString().slice(0, 10)}.xlsx`,
        );
        this.showEnrollmentPicker = false;
        this.alert.success(`Exported ${rows.length} record(s)`);
      },
      error: (err: any) => {
        this.enrollmentExporting = false;
        this.alert.error(err?.error?.message || 'Failed to load enrollment report');
      },
    });
  }

  // ===================== SNJ =====================

  resetSnjFilter(): void {
    this.snjFilter = { testDateFrom: '', testDateTo: '', programCode: '', programOffered1: '' };
    this.snjSummary = null;
    this.snjRows = [];
  }

  runSnjReport(): void {
    const f = this.snjFilter;
    const body: any = { tenantId: this.entiId };
    const testDateFrom = this.toEpochMs(f.testDateFrom);
    const testDateTo = this.toEpochMs(f.testDateTo);
    if (testDateFrom) body.testDateFrom = testDateFrom;
    if (testDateTo) body.testDateTo = testDateTo;
    if (f.programCode) body.programCode = f.programCode;
    if (f.programOffered1) body.programOffered1 = f.programOffered1;

    this.snjLoading = true;
    this.api.fetchData(body, 'reports/admission', 'snj').subscribe({
      next: (res: any) => {
        this.snjLoading = false;
        if (!res?.status) {
          this.alert.error(res?.message || 'Failed to load SNJ report');
          return;
        }
        this.snjSummary = res?.summary || null;
        this.snjRows = Array.isArray(res?.data) ? res.data : [];
      },
      error: (err: any) => {
        this.snjLoading = false;
        this.alert.error(err?.error?.message || 'Failed to load SNJ report');
      },
    });
  }

  exportSnj(): void {
    if (!this.snjRows.length) {
      this.alert.error('Run the report first');
      return;
    }
    this.excelExport.exportRows(
      this.snjRows,
      SNJ_COLUMNS,
      `SNJ_Report_${new Date().toISOString().slice(0, 10)}.xlsx`,
    );
  }

  trackByIndex(i: number): number {
    return i;
  }

  // ===================== Analysis =====================

  resetAnalysisFilter(): void {
    this.analysisFilter = { testDateFrom: '', testDateTo: '', programCode: '', testCity: '', centerCode: '' };
    this.analysisData = null;
    this.analysisHighlights = [];
    this.destroyAnalysisCharts();
  }

  runAnalysisReport(): void {
    const f = this.analysisFilter;
    const body: any = { tenantId: this.entiId };
    const testDateFrom = this.toEpochMs(f.testDateFrom);
    const testDateTo = this.toEpochMs(f.testDateTo);
    if (testDateFrom) body.testDateFrom = testDateFrom;
    if (testDateTo) body.testDateTo = testDateTo;
    if (f.programCode) body.programCode = f.programCode;
    if (f.testCity) body.testCity = f.testCity;
    if (f.centerCode) body.centerCode = f.centerCode;

    this.analysisLoading = true;
    this.api.fetchData(body, 'reports/admission', 'analysis').subscribe({
      next: (res: any) => {
        this.analysisLoading = false;
        if (!res?.status) {
          this.alert.error(res?.message || 'Failed to load analysis report');
          return;
        }
        this.analysisData = res?.data || null;
        this.analysisHighlights = this.buildAnalysisHighlights();
        // Put the chart canvases in the DOM now — with event coalescing on (main.ts) the next
        // automatic change detection can run after a setTimeout, leaving the charts blank.
        this.cdr.detectChanges();
        this.renderAnalysisCharts();
      },
      error: (err: any) => {
        this.analysisLoading = false;
        this.alert.error(err?.error?.message || 'Failed to load analysis report');
      },
    });
  }

  funnelConversion(from: number, to: number): string {
    if (!from) return '—';
    return `${Math.round((to / from) * 100)}%`;
  }

  /** Whole-number percentage of `part` in `total` (0 when there is no total). */
  pct(part: number, total: number): number {
    return total ? Math.round((part / total) * 100) : 0;
  }

  private destroyAnalysisCharts(): void {
    this.analysisCharts.forEach((c) => c.destroy());
    this.analysisCharts = [];
  }

  private monthLabel(key: string | null): string {
    if (!key) return 'No date';
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m - 1, 1).toLocaleString('en-IN', { month: 'short', year: 'numeric' });
  }

  private sortedClasses() {
    const num = (v: string | null) => parseInt(v || '', 10) || 99;
    return [...(this.analysisData?.classWise || [])].sort((a, b) => num(a._id) - num(b._id));
  }

  // Plain-language takeaways shown above the charts.
  private buildAnalysisHighlights(): { icon: string; title: string; text: string }[] {
    const a = this.analysisData;
    if (!a || !a.funnel.registered) return [];
    const out: { icon: string; title: string; text: string }[] = [];
    const f = a.funnel;

    out.push({
      icon: 'fa-user-check',
      title: `${this.pct(f.appeared, f.registered)}% have a result`,
      text: `${f.registered - f.appeared} of ${f.registered} registered students have no result yet.`,
    });

    const bestClass = this.sortedClasses()
      .filter((c) => c.appeared >= 10)
      .sort((x, y) => y.selected / y.appeared - x.selected / x.appeared)[0];
    if (bestClass) {
      out.push({
        icon: 'fa-trophy',
        title: `Class ${bestClass._id || '—'} selects best`,
        text: `${this.pct(bestClass.selected, bestClass.appeared)}% of its students with a result were selected.`,
      });
    }

    const topCity = a.geography[0];
    if (topCity) {
      out.push({
        icon: 'fa-location-dot',
        title: `${topCity._id || 'Unknown'} leads`,
        text: `${this.pct(topCity.registered, f.registered)}% of all registrations (${topCity.registered}).`,
      });
    }

    const topWaiver = [...a.waivers].sort((x, y) => y.count - x.count)[0];
    if (topWaiver) {
      out.push({
        icon: 'fa-percent',
        title: `${topWaiver._id}% waiver is most common`,
        text: `Offered to ${topWaiver.count} students.`,
      });
    }
    return out;
  }

  private renderAnalysisCharts(): void {
    this.destroyAnalysisCharts();
    const a = this.analysisData;
    if (!a) return;

    // Colour follows the measure on every chart: blue = registered, teal = with result, orange = selected.
    const REGISTERED = '#1B6FB0';
    const APPEARED = '#00A888';
    const SELECTED = '#F26522';
    const GRID = '#eef0f3';

    const bar = (
      id: string,
      labels: string[],
      datasets: { label: string; data: number[]; backgroundColor: string }[],
      horizontal = false,
    ) => {
      if (!document.getElementById(id)) return;
      this.analysisCharts.push(
        new Chart(id, {
          type: 'bar',
          data: {
            labels,
            datasets: datasets.map((d) => ({ ...d, borderRadius: 4, maxBarThickness: 26 })),
          },
          options: {
            indexAxis: horizontal ? 'y' : 'x',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: {
                display: datasets.length > 1,
                position: 'bottom',
                labels: { boxWidth: 10, boxHeight: 10 },
              },
            },
            scales: {
              x: { beginAtZero: true, grid: { display: horizontal, color: GRID }, border: { display: false } },
              y: { beginAtZero: true, grid: { display: !horizontal, color: GRID }, border: { display: false } },
            },
          },
        }),
      );
    };

    const f = a.funnel;
    bar(
      'reportFunnelChart',
      ['Registered', 'With result', 'Selected', 'Confirmed', 'Enrolled'],
      [{ label: 'Students', data: [f.registered, f.appeared, f.selected, f.confirmed, f.enrolled], backgroundColor: REGISTERED }],
      true,
    );

    bar(
      'reportCategoryChart',
      a.resultCategories.map((c) => c._id || 'No result yet'),
      [{ label: 'Students', data: a.resultCategories.map((c) => c.count), backgroundColor: REGISTERED }],
    );

    bar('reportMonthlyChart', a.monthly.map((m) => this.monthLabel(m._id)), [
      { label: 'Registered', data: a.monthly.map((m) => m.registered), backgroundColor: REGISTERED },
      { label: 'With result', data: a.monthly.map((m) => m.appeared), backgroundColor: APPEARED },
      { label: 'Selected', data: a.monthly.map((m) => m.selected), backgroundColor: SELECTED },
    ]);

    const classes = this.sortedClasses();
    bar('reportClassChart', classes.map((c) => c._id || 'Unknown'), [
      { label: 'Registered', data: classes.map((c) => c.registered), backgroundColor: REGISTERED },
      { label: 'With result', data: classes.map((c) => c.appeared), backgroundColor: APPEARED },
      { label: 'Selected', data: classes.map((c) => c.selected), backgroundColor: SELECTED },
    ]);

    const cities = a.geography.slice(0, 8);
    bar(
      'reportCityChart',
      cities.map((c) => c._id || 'Unknown'),
      [
        { label: 'Registered', data: cities.map((c) => c.registered), backgroundColor: REGISTERED },
        { label: 'Selected', data: cities.map((c) => c.selected), backgroundColor: SELECTED },
      ],
      true,
    );

    bar(
      'reportWaiverChart',
      a.waivers.map((w) => `${w._id}%`),
      [{ label: 'Students', data: a.waivers.map((w) => w.count), backgroundColor: SELECTED }],
    );
  }
}
