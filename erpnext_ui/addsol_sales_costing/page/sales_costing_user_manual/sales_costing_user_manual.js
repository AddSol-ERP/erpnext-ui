frappe.pages["sales-costing-user-manual"].on_page_load = function (wrapper) {
	const page = frappe.ui.make_app_page({
		parent: wrapper,
		title: __("Planning User Manual"),
		single_column: true,
	});

	page.main.html(`
		<style>
			.sales-costing-guide { max-width: 1180px; margin: 0 auto; line-height: 1.6; }
			.sales-costing-guide h2 { margin-top: 32px; padding-bottom: 8px; border-bottom: 1px solid var(--border-color); }
			.sales-costing-guide h3 { margin-top: 24px; }
			.sales-costing-guide h4 { margin-top: 18px; }
			.sales-costing-guide .guide-card { padding: 16px; margin: 12px 0; border: 1px solid var(--border-color); border-radius: 8px; background: var(--card-bg); }
			.sales-costing-guide .guide-note { padding: 12px 16px; margin: 12px 0; border-left: 4px solid var(--blue-500); background: var(--subtle-fg); }
			.sales-costing-guide .guide-warn { border-left-color: var(--orange-500); }
			.sales-costing-guide .guide-toc { columns: 2; }
			.sales-costing-guide table { width: 100%; }
			.sales-costing-guide th { text-align: left; }
			.sales-costing-guide td, .sales-costing-guide th { vertical-align: top; }
			.sales-costing-guide code { white-space: nowrap; }
			@media (max-width: 700px) { .sales-costing-guide .guide-toc { columns: 1; } }
		</style>
		<div class="sales-costing-guide">
			<div class="guide-card">
				<h2 style="margin-top:0;border:0">Planning: user guide</h2>
				<p>This guide explains the Planning workspace, estimate and schedule forms, reports, terminology, and a practical way to review results. Use it as an operating guide for planning and analysis.</p>
				<p><strong>Keep the two planning tracks separate:</strong> PreDesign Cost tracks material, service, and overhead amounts. Operation Schedule Plan tracks operation dates by Operation Head and supports both plan-level and operation-level resource assignments. The operation report compares schedule dates with Job Card time logs.</p>
			</div>

			<div class="guide-card">
				<h3 style="margin-top:0">Contents</h3>
				<ol class="guide-toc">
					<li><a href="#sc-overview">At a glance</a></li>
					<li><a href="#sc-terms">Terms and calculations</a></li>
					<li><a href="#sc-navigation">Workspace and screens</a></li>
					<li><a href="#sc-predesign">Create and use a PreDesign Cost</a></li>
					<li><a href="#sc-schedule">Create an Operation Schedule Plan</a></li>
					<li><a href="#sc-operation-setup">Set up Operation Heads and operations</a></li>
					<li><a href="#sc-material-reports">Analyze material cost reports</a></li>
					<li><a href="#sc-operation-reports">Analyze operation schedule reports</a></li>
					<li><a href="#sc-maintenance">Master data and maintenance tools</a></li>
					<li><a href="#sc-troubleshooting">Troubleshooting and review checklist</a></li>
				</ol>
			</div>

			<h2 id="sc-overview">1. At a glance</h2>
			<ol>
				<li>Maintain <strong>Cost Heads</strong> for estimate and purchase-cost grouping. Assign a Cost Head to each relevant Item.</li>
				<li>Create a <strong>PreDesign Cost</strong> with one row per Cost Head. Review the calculated estimate and margin, then submit the document.</li>
				<li>Link the submitted estimate to the appropriate Quotation. When the order-conversion workflow creates a Project and Sales Order, the links can be filled back to the estimate.</li>
				<li>Create an <strong>Operation Schedule Plan</strong> for the Project. Add one row for each Operation Head and enter planned Start and End Dates. Add plan-wide and operation-specific resources in their separate tables when needed.</li>
				<li>Maintain the Operation Head on the Operation, Routing/BOM row, or Work Order snapshot. Create Job Cards and record their time logs as the work happens.</li>
				<li>Use the material reports for estimate-to-purchase analysis, and the operation reports for planned dates versus Job Card actual dates and hours.</li>
			</ol>
			<div class="guide-note"><strong>Important:</strong> Reports read ERPNext documents; they do not post accounting entries, change stock valuation, or calculate payroll. A blank actual date means the required Work Order operation or Job Card time-log timestamp is not available or could not be matched.</div>

			<h2 id="sc-terms">2. Terms and calculations</h2>
			<table class="table table-bordered table-sm">
				<thead><tr><th>Term</th><th>Meaning in this app</th></tr></thead>
				<tbody>
					<tr><td><strong>Cost Head</strong></td><td>A material-cost grouping used on PreDesign Cost rows and in BOM, Purchase Order, and Purchase Invoice variance. It may be a group with child heads. It is separate from Operation Head.</td></tr>
					<tr><td><strong>Operation Head</strong></td><td>A grouping for work activities, such as Assembly Labor or Machine Time. It connects planned schedule dates to actual Work Order operations. It is separate from Cost Head.</td></tr>
					<tr><td><strong>Operation</strong></td><td>The named manufacturing activity, for example Cutting or Assembly. The Operation can carry default Operation Head and Effective Rate / Hour; it is not itself a schedule row.</td></tr>
					<tr><td><strong>PreDesign Cost</strong></td><td>The pre-order estimate for material, service, and overhead. It is grouped by Cost Head and is not where operation dates or operation costs are entered.</td></tr>
					<tr><td><strong>Operation Schedule Plan</strong></td><td>A separate Project plan with one row per Operation Head and planned Start Date / End Date. It has no Operation, planned time, rate, or amount field.</td></tr>
					<tr><td><strong>Plan-level resource assignment</strong></td><td>A resource assigned to the entire plan, such as a project coordinator. It has no Operation Head.</td></tr>
					<tr><td><strong>Operation-level resource assignment</strong></td><td>A resource assigned to one Operation Head on the plan.</td></tr>
					<tr><td><strong>Resource Type scope</strong></td><td>Controls where a Resource Type may be used: Plan-Level, Operation-Level, or Both.</td></tr>
					<tr><td><strong>Capacity Unit</strong></td><td>An ERPNext UOM selected from the UOM master, used with a planned capacity value.</td></tr>
					<tr><td><strong>Work Order planned hours</strong></td><td>The planned operation duration carried by Work Order Operation, in minutes in ERPNext. The report converts it to hours. It is independent of Operation Schedule Plan dates.</td></tr>
					<tr><td><strong>Job Card effort</strong></td><td>The sum of Job Card Time Log minutes. This is the report's source for actual hours, not the Job Card header duration.</td></tr>
					<tr><td><strong>Actual elapsed dates</strong></td><td>The earliest logged <code>from_time</code> and latest logged <code>to_time</code> for the matched Job Card time logs. These timestamps supply actual start/end in the operation report.</td></tr>
					<tr><td><strong>Effective Rate / Hour</strong></td><td>Reviewed planning rate stored in the app's custom field. If blank, the operation report may show ERPNext Workstation <code>hour_rate</code> as a labelled read-time fallback. It does not copy the fallback into the budget field.</td></tr>
					<tr><td><strong>Allocation</strong></td><td>Where a BOM, purchase order, or invoice line was assigned. An unresolved connected line is Unallocated; a real Cost Head with spend but no estimate row may appear as Unallocated / Not in PreDesign.</td></tr>
					<tr><td><strong>Variance</strong></td><td>Difference from the baseline. In material reports, committed or actual variance equals that layer minus PreDesign Cost. In date reports, positive day variance means actual was later than planned.</td></tr>
				</tbody>
			</table>

			<h3>Material estimate math</h3>
			<ul>
				<li>Each PreDesign Cost row amount = <code>Qty × Base Price</code>, rounded to two decimal places.</li>
				<li>The estimate total is the sum of its item rows, including Material, Service, and Overhead Cost Heads.</li>
				<li>Margin Amount = Selling Price − Estimate Total. Margin Percent = Margin Amount ÷ Selling Price × 100; it is zero when Selling Price is zero.</li>
				<li>Operation Schedule Plan dates and operation report amounts do not change PreDesign Cost totals or margin.</li>
			</ul>

			<h3>Four material-cost layers</h3>
			<table class="table table-bordered table-sm">
				<thead><tr><th>Layer</th><th>What it represents</th><th>Source</th></tr></thead>
				<tbody>
					<tr><td>PreDesign Cost</td><td>Initial cost baseline</td><td>Submitted PreDesign Cost for the Project</td></tr>
					<tr><td>BOM Estimate</td><td>Engineering estimate based on BOMs and Work Orders</td><td>Submitted Work Orders and applicable active Project BOMs</td></tr>
					<tr><td>Committed PO</td><td>Purchasing commitment</td><td>Submitted Purchase Order lines</td></tr>
					<tr><td>Actual PI</td><td>Invoiced amount</td><td>Submitted Purchase Invoice lines; returns reduce the net amount</td></tr>
				</tbody>
			</table>

			<h2 id="sc-navigation">3. Workspace and screens</h2>
			<p>Open <strong>Selling → Planning</strong>. The workspace groups its links into three cards:</p>
			<ul>
				<li><strong>PreDesign Costing:</strong> PreDesign Cost, PreDesign Cost Settings, Cost Head, PreDesign Cost Variance, and its summary.</li>
				<li><strong>Operation Planning:</strong> Operation Schedule Plan, Operation Head, Resource Type, Outsourced Team, Operation Cost and Schedule, and its Project summary.</li>
				<li><strong>Reports and Help:</strong> Items Without Cost Head, Operation Head Backfill, and this manual.</li>
			</ul>
			<p>Project and PreDesign Cost forms also provide shortcuts to related plans and reports. These shortcuts do not replace the normal save, submit, or permission checks.</p>

			<h3>Screen guide</h3>
			<table class="table table-bordered table-sm">
				<thead><tr><th>Screen</th><th>Purpose</th><th>Typical user action</th></tr></thead>
				<tbody>
					<tr><td>PreDesign Cost</td><td>Build and submit the cost baseline; link it to sales documents.</td><td>Add Cost Head rows, check amounts and margin, submit, then select it on the Quotation.</td></tr>
					<tr><td>PreDesign Cost Settings</td><td>Set estimate and purchase validation options.</td><td>System Manager reviews the default head and submit rules.</td></tr>
					<tr><td>Cost Head</td><td>Maintain material/service/overhead groupings.</td><td>Create or organize heads; set the line type and sort order.</td></tr>
					<tr><td>Operation Schedule Plan</td><td>Plan start/end dates by Operation Head for one Project, with separate tables for plan-level and operation-level resource assignments.</td><td>Enter each head once with required dates. Add resources at the scope that matches the assignment.</td></tr>
					<tr><td>Operation Head</td><td>Maintain operation groupings.</td><td>Use the same head names across Operations, Routing/BOM rows, Work Orders, plans, and reports.</td></tr>
					<tr><td>Resource Type</td><td>Configure the resource source and allowed assignment scope.</td><td>Choose Employee, Workstation, or Outsourced Team, then choose Plan-Level, Operation-Level, or Both.</td></tr>
					<tr><td>Outsourced Team</td><td>Maintain assignable external teams linked to Suppliers.</td><td>Set an optional default capacity and UOM for use in either assignment table.</td></tr>
					<tr><td>PreDesign Cost Variance</td><td>Compare one Project's estimate with BOM, PO, and PI layers.</td><td>Run with a Project; narrow by Work Order or Cost Head as needed.</td></tr>
					<tr><td>Operation Cost and Schedule</td><td>Compare planned head dates and Work Order activity with Job Card actuals.</td><td>Run with a Project or Work Order, then review dates, variances, hours, notes, and message.</td></tr>
				</tbody>
			</table>

			<h2 id="sc-predesign">4. Create and use a PreDesign Cost</h2>
			<h3>Before entering the estimate</h3>
			<ol>
				<li>Confirm the Project/customer and the Cost Heads you need. Each Cost Head has a line type: Material, Service, or Overhead.</li>
				<li>Confirm Items have a Cost Head when they will be used in BOM or purchasing comparisons. Use Items Without Cost Head to find gaps.</li>
				<li>Choose the company currency for the estimate. The variance report compares base amounts from purchasing documents, so the estimate should be in company currency for a meaningful comparison.</li>
			</ol>

			<h3>Enter the document</h3>
			<ol>
				<li>Create a PreDesign Cost. Enter Customer and the available estimate details such as Cost Date, Currency, Rating Description, Copper CC Reference, and Remarks.</li>
				<li>Add one row per Cost Head. Enter Description, Drawing Ref if useful, Qty, UOM, and Base Price. The system derives Line Type from Cost Head and calculates Amount.</li>
				<li>Enter Selling Price if margin analysis is required. Review Material Total, Margin Amount, and Margin Percent before submitting.</li>
				<li>Save as Draft while preparing. Submit the estimate when it is approved as the baseline. A duplicate Cost Head is normally rejected; System Manager can enable duplicates in settings if the business case requires it.</li>
				<li>To import rows, use <strong>Import Lines from Excel</strong> while the estimate is a draft. Accepted headers include Cost Head, Description, Drawing Ref, Qty, UOM, and Base Price. The import asks before replacing the current rows. Check the resulting rows and save the document.</li>
			</ol>
			<div class="guide-note guide-warn"><strong>Import caution:</strong> the PreDesign import replaces the existing item table after confirmation. Export or preserve the current lines first if you need to keep them.</div>

			<h3>Link the estimate to the sales flow</h3>
			<ul>
				<li>Submit the PreDesign Cost first. Only a submitted estimate can be selected on a Quotation.</li>
				<li>Select the estimate in the Quotation's PreDesign Cost field. A Quotation can link to one estimate, and an estimate cannot be linked to another active Quotation.</li>
				<li>Project and Sales Order links are associated during order conversion when the optional workflow integration is installed. Do not treat the links as proof that all BOM or purchasing costs have posted.</li>
				<li>A converted estimate is a historical baseline. The app prevents cancelling or amending it while it remains linked to a Project or Sales Order.</li>
			</ul>
			<p>The PreDesign Cost form's <strong>Operation Schedule Plan</strong> button opens an existing plan linked to the estimate or starts a new one. It does not add operation rows back into the estimate.</p>

			<h2 id="sc-schedule">5. Create an Operation Schedule Plan</h2>
			<ol>
				<li>Open Operation Schedule Plan from the Planning workspace, from a Project shortcut, or from the PreDesign Cost shortcut.</li>
				<li>Use the Planning Context and Related Documents sections to connect Customer, Project, Company, Work Order, Quotation, Sales Order, and PreDesign Cost. Customer and Company filter Project choices. Project, Company, and Sales Order filter Work Orders; related sales and estimate links are filtered by the available Customer and Project values.</li>
				<li>Changing Customer, Project, or Company clears dependent links so the plan cannot retain references to the previous context. Changing Quotation or Sales Order also clears related downstream links.</li>
				<li>Add one row for each Operation Head. Enter Start Date and End Date; End Date must not be earlier than Start Date. A head can appear only once on a plan.</li>
				<li>Save while drafting. Submit the plan when it is ready for use in reporting. Keep one current, non-cancelled plan per Project where possible; the report uses the latest modified non-cancelled plan (draft or submitted) for that Project.</li>
				<li>Revise dates on the current plan or amend it according to your document-control process. Ensure the latest plan is the intended schedule before analyzing the report.</li>
			</ol>
			<div class="guide-note"><strong>Plan scope:</strong> a plan row represents an Operation Head date range, not an individual Operation. Do not look for an Operation selector, planned minutes, budget rate, or schedule amount on this screen; these fields are intentionally not part of the plan.</div>
			<h3>Assign resources at the right scope</h3>
			<ul>
				<li><strong>Plan-Level Resource Assignments:</strong> use for resources responsible for the whole Project Operation Plan. These rows do not have an Operation Head.</li>
				<li><strong>Operation-Level Resource Assignments:</strong> use for a resource dedicated to an Operation Head. Add that head to the Operation Schedule first.</li>
				<li>Select a Resource Type in either table. Its Assignment Scope must allow that table. Both allows the type in either table; it does not create an assignment automatically in both.</li>
				<li>Resource Type determines whether the row selects an Employee, Workstation, or Outsourced Team. Only the matching resource field is used. The source-specific fields, including Outsourced Team, are available in the assignment grid.</li>
				<li>Enter Planned Capacity when useful and select its UOM. The Resource Type default UOM fills a blank assignment UOM. An Outsourced Team can provide default capacity and UOM values when the team is selected.</li>
			</ul>
			<div class="guide-note guide-warn"><strong>Capacity planning:</strong> capacity values are stored for reference. The app does not check availability or detect capacity conflicts across plans or between plan-level and operation-level assignments.</div>

			<h2 id="sc-operation-setup">6. Set up Operation Heads and operations</h2>
			<h3>Use one consistent Operation Head</h3>
			<ol>
				<li>Maintain the Head in the Operation Head master. Heads can be organized into groups for filtering and review.</li>
				<li>On the Operation master, set the default Operation Head for the activity. A Effective Rate / Hour may also be set when the business has reviewed one.</li>
				<li>On Routing/BOM operation rows, confirm or override the Operation Head. The head flows to draft Work Order operation snapshots when those records are prepared.</li>
				<li>Before submitting a Work Order, check its operation heads and rates. Submitted Work Orders are treated as historical snapshots and are not backfilled by the maintenance tool.</li>
				<li>Record actual activity through Job Cards and their Time Logs. Accurate From Time and To Time entries are required for actual start/end comparisons.</li>
			</ol>
			<p>The field called Operation Cost Head is a legacy field. Use Operation Head for new mappings. If the old field remains in the Operation list after migration, update the app and run the pending migration patch; do not maintain both fields as separate classifications.</p>

			<h2 id="sc-material-reports">7. Analyze material cost reports</h2>
			<h3>PreDesign Cost Variance: Project detail</h3>
			<p>Choose Company and Project. Optionally choose a Work Order to narrow the BOM, PO, and PI layers, select a Cost Head (including its child heads), turn on Show Item Detail, or include landed cost for linked Purchase Receipts.</p>
			<p>Read each row from left to right: Cost Head and Line Type identify the grouping; Allocation indicates the Project or an exception bucket; the four amount columns show the estimate, engineering estimate, commitment, and invoice actual.</p>
			<table class="table table-bordered table-sm">
				<thead><tr><th>Result</th><th>How to interpret it</th><th>Suggested follow-up</th></tr></thead>
				<tbody>
					<tr><td>Variance (Committed)</td><td>Committed PO − PreDesign Cost. Positive is above the baseline and is highlighted red; negative is below and green.</td><td>Review open/submitted PO quantities, rates, allocation links, and whether purchasing used the intended Cost Head.</td></tr>
					<tr><td>Variance (Actual)</td><td>Actual PI − PreDesign Cost. Positive means invoiced amount exceeds baseline; negative means it is below.</td><td>Compare invoice quantities and values with the PO, receipts, returns, and any included landed costs.</td></tr>
					<tr><td>BOM Estimate</td><td>Engineering estimate from submitted Work Orders and applicable Project BOMs.</td><td>Use it to see whether the initial estimate has been reflected in engineering. It is not a purchase commitment.</td></tr>
					<tr><td>BOM Priced %</td><td>BOM Estimate as a percentage of PreDesign Cost for that Cost Head.</td><td>Use as a coverage indicator; it is not a completion percentage or schedule measure.</td></tr>
					<tr><td>Unallocated</td><td>A connected purchase line did not resolve to a Project.</td><td>Correct the Project, Work Order, or line links on the source transaction and rerun the report.</td></tr>
					<tr><td>Unallocated / Not in PreDesign</td><td>A real Cost Head has spend but no corresponding Cost Head row in the baseline.</td><td>Decide whether the baseline omitted a cost or whether the purchase line was coded incorrectly.</td></tr>
				</tbody>
			</table>
			<p>With Show Item Detail off, the report groups at Cost Head and allocation level. With it on, BOM/PO/PI rows split by Item; PreDesign rows have no Item code and use their description. If a Cost Head is blank on a purchase or BOM row, the configured Default Cost Head is used for grouping.</p>

			<h3>PreDesign Cost Variance Summary: Sales Orders</h3>
			<p>This report provides one row per Sales Order within the selected company, date range, and optional Customer. It aggregates the same four layers by the Sales Order's Project. Use it to find orders with high committed or invoiced variance, then open the detail report for a Project to identify the responsible Cost Heads. Lines that cannot be assigned to a Project are called out in the report message because they cannot be attributed to a Sales Order.</p>

			<h2 id="sc-operation-reports">8. Analyze operation schedule reports</h2>
			<h3>Operation Cost and Schedule: Project + Operation Head detail</h3>
			<p>Select Company and either a Project or Work Order. Add Operation Head to focus on one group. The report has one row per Project and Operation Head. It aggregates all matching Work Order operations and their Job Card actuals under that head, and also shows a planned-only row when no Work Order operation matches.</p>
			<table class="table table-bordered table-sm">
				<thead><tr><th>Column group</th><th>Meaning</th><th>How to analyze it</th></tr></thead>
				<tbody>
					<tr><td>Planned Start / End Date</td><td>Dates from the latest active Operation Schedule Plan for the Project and Operation Head. If a plan date is absent, Work Order planned dates are used as fallback.</td><td>These are calendar dates from the plan. They do not contain a planned time of day. The same plan dates are compared against the combined operations for that Project and head.</td></tr>
					<tr><td>Actual Start / End Date-Time</td><td>Earliest Job Card Time Log From Time and latest To Time across all operations matched to the Project and Operation Head.</td><td>Blank means there is no matched time log timestamp yet. The Note explains when the report has only planned dates.</td></tr>
					<tr><td>Start / End Variance (Days)</td><td>Actual calendar date minus planned date. Positive means late; negative means early; zero means same calendar date.</td><td>Use the two variances to distinguish a late start from a late finish. Time of day is shown in Actual Start/End but variance is in calendar days.</td></tr>
					<tr><td>Planned Hours</td><td>Work Order Operation time in minutes divided by 60.</td><td>This is ERPNext operation duration, not a value entered on Operation Schedule Plan.</td></tr>
					<tr><td>Actual Hours</td><td>Sum of matched Job Card Time Log minutes divided by 60.</td><td>This is logged effort. It can differ from elapsed calendar span when work is interrupted or multiple logs overlap.</td></tr>
					<tr><td>Planned / Actual Cost</td><td>Corresponding hours multiplied by Effective Rate / Hour. Actual at Budget Rate is an estimate indicator.</td><td>It is not payroll, a GL amount, or ERPNext operating cost. Check Rate Source to see whether the custom rate or Workstation fallback priced the row.</td></tr>
					<tr><td>Note</td><td>Explains missing rate, missing time logs, an open log, or missing planned dates.</td><td>Resolve data-quality notes before using a row as a performance conclusion.</td></tr>
				</tbody>
			</table>
			<p>For a reliable match, Job Card operation_id should point to the Work Order Operation. When it is absent, the report falls back to Work Order plus Operation. Corrective Job Cards are excluded. If a Work Order has no operation rows, the report can show the plan dates but cannot assign actuals to heads.</p>

			<h3>Operation Cost Schedule Summary: Project</h3>
			<p>This report groups detail rows by Project. It shows hours/cost totals, late Operation Head count, earliest planned start, latest planned finish, earliest actual start, and latest actual finish. Use it to identify Projects whose actual work window has moved beyond the planned window, then open the detail report to find which Operation Heads and Job Cards explain the shift.</p>
			<div class="guide-note guide-warn"><strong>Interpretation:</strong> a Project's earliest/latest dates summarize its overall window; they do not mean every operation starts or finishes at those dates. Compare individual rows in the detail report before assigning responsibility.</div>

			<h3>A practical review sequence</h3>
			<ol>
				<li>Check the report message for scope, Work Orders, operation heads and operation counts, matched Job Cards, missing rates, and unmatched cards.</li>
				<li>Confirm each Operation Head has planned Start and End Dates in the current plan.</li>
				<li>Compare Planned Start to Actual Start, then Planned End to Actual End. Read positive day variance as late.</li>
				<li>Check the Note and Job Card logs before interpreting blank actuals or zero actual hours.</li>
				<li>Review hours and cost separately from dates: planned hours come from Work Order operations; actual hours come from time logs.</li>
				<li>Review rate source before interpreting cost differences. Correct the approved custom budget rate when appropriate; do not assume the Workstation fallback is a reviewed planning rate.</li>
			</ol>

			<h2 id="sc-maintenance">9. Master data and maintenance tools</h2>
			<h3>Cost Head and PreDesign Cost Settings</h3>
			<ul>
				<li><strong>Line Type:</strong> labels the Cost Head as Material, Service, or Overhead. It helps categorize estimate rows but does not alter the row amount formula.</li>
				<li><strong>Parent Cost Head / Is Group:</strong> supports a hierarchy and filtering a parent together with its descendants.</li>
				<li><strong>Default Cost Head:</strong> catch-all grouping when source Item or estimate Cost Head is blank. Use a clearly named unclassified head so uncategorized values remain visible.</li>
				<li><strong>Enforce Cost Head On Purchase:</strong> when enabled, blocks submission of supported Material Request, Purchase Order, or BOM documents containing Items without a Cost Head. Drafts remain editable.</li>
				<li><strong>Require PreDesign Cost On Quotation:</strong> when enabled, blocks Quotation submission without a linked submitted estimate.</li>
				<li><strong>Allow Duplicate Cost Heads:</strong> permits repeated Cost Head rows on one estimate. Leave disabled when each Cost Head should have one consolidated row.</li>
			</ul>
			<p>System Manager maintains these settings. Other listed roles can read them.</p>

			<h3>Items Without Cost Head</h3>
			<p>This housekeeping report finds enabled Items whose Item Cost Head is blank. Use Item Group and Item Code Contains to narrow the list; Include Disabled Items adds disabled Items. The report has a row limit, so narrow filters if the list is large.</p>
			<p>To bulk assign: download/export the affected Item Codes, prepare a CSV or Excel sheet with <code>item_code</code> and <code>cost_head</code> columns, click Bulk Assign Cost Heads, upload, review the dry-run changes and errors, then Apply only when the preview is correct. Human-readable headers such as Item Code and Cost Head are accepted. Existing Item Cost Heads may be replaced by this bulk tool; inspect the Current value in the preview. Any validation error blocks the whole apply.</p>

			<h3>Resource Type and Outsourced Team</h3>
			<ul>
				<li><strong>Resource Source:</strong> selects Employee, Workstation, or Outsourced Team. The assignment row then requires one matching, active resource.</li>
				<li><strong>Assignment Scope:</strong> choose Plan-Level, Operation-Level, or Both. Existing Resource Types default to Operation-Level to preserve their previous use.</li>
				<li><strong>Allow Multiple Resources:</strong> when disabled, a Resource Type can have one resource per plan in the plan-level table or one resource per Operation Head in the operation-level table.</li>
				<li><strong>Default Capacity Unit:</strong> select a UOM from ERPNext's UOM master. Capacity Unit on assignments and Outsourced Team defaults also use this master.</li>
				<li><strong>Outsourced Team:</strong> link each team to its Supplier. Optional default capacity and UOM values can prefill assignments. A team or Resource Type cannot be deleted while assignments refer to it.</li>
			</ul>

			<h3>Operation Head Backfill</h3>
			<p>This report previews head/rate mappings that can be copied into blank custom fields on Operation, BOM Operation, and draft Work Order Operation rows. Opening the report does not write data. A System Manager can use Apply Backfill after reviewing the preview. Existing values are not overwritten, budget rates are not guessed, and submitted Work Orders are never modified.</p>

			<h2 id="sc-troubleshooting">10. Troubleshooting and review checklist</h2>
			<table class="table table-bordered table-sm">
				<thead><tr><th>What you see</th><th>Check this</th></tr></thead>
				<tbody>
					<tr><td>Planned dates appear, actual dates are blank</td><td>Check that Work Order operation rows exist, have an Operation Head, and have Job Cards with Time Logs containing From Time and To Time. A submitted Work Order with no operations cannot yield head-level actuals.</td></tr>
					<tr><td>Actual hours are zero but Job Cards exist</td><td>Confirm time was entered in Job Card Time Logs and that the Job Card is not corrective. Check operation_id linkage or the Work Order and Operation pairing.</td></tr>
					<tr><td>Plan dates do not appear</td><td>Check the Project on the plan, required dates on each row, and whether a newer non-cancelled plan exists. The latest modified plan, whether draft or submitted, is used.</td></tr>
					<tr><td>Operation Head is blank on a Work Order row</td><td>Check the Operation, Routing, and BOM defaults. Use Operation Head Backfill for a preview; never assume a submitted snapshot will be changed.</td></tr>
					<tr><td>Rate Source says Workstation hour_rate</td><td>The custom Effective Rate / Hour was blank. Decide whether a reviewed custom planning rate should be entered.</td></tr>
					<tr><td>Cost appears under Unallocated</td><td>Follow Project, Work Order, and transaction line links to locate the missing Project allocation.</td></tr>
					<tr><td>Spend appears as Not in PreDesign</td><td>Check whether the Cost Head was omitted from the estimate or the transaction was coded incorrectly.</td></tr>
					<tr><td>Old Operation Cost Head appears in a list</td><td>Update the app and run migrate so the legacy list-view patch hides it. Use Operation Head for new classifications.</td></tr>
					<tr><td>A report fails to import or shows stale behavior</td><td>Confirm the app is installed and migrated on the site, report module ownership is Addsol Sales Costing, then clear cache and reload. Ask System Manager to review the traceback if it persists.</td></tr>
				</tbody>
			</table>

			<h3>Before sharing a report</h3>
			<ul>
				<li>Check Company and Project/Work Order filters.</li>
				<li>For material variance, confirm whether item detail and landed cost are enabled.</li>
				<li>For operation analysis, confirm the current schedule plan, Work Order operation heads, and Job Card time logs.</li>
				<li>Read the report message and row Notes; they explain missing or unmatched data.</li>
				<li>Confirm the currency context and state whether operation costs are planning indicators rather than accounting actuals.</li>
			</ul>
			<p class="text-muted">Access to some documents and report actions depends on your role. Contact a System Manager if a workspace link or action is unavailable.</p>
		</div>
	`);
};
