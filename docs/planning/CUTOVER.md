# Move a site from addsol_planning to erpnext_ui

`erpnext_ui` now contains the Planning DocTypes, reports, workspace, form scripts,
APIs, setup, and patches. Keep `addsol_planning` installed until `erpnext_ui` has
been deployed and migrated on every site that has it installed.

1. Deploy the updated `erpnext_ui` app while the `addsol_planning` source app is
   still present on the bench.
2. Run `bench --site <site> migrate`. The `transfer_module_ownership` patch moves
   the **Addsol Sales Costing** Module Def to `erpnext_ui` before the old app is
   removed. This matters because Frappe uninstall deletes every module owned by
   the app being removed, including its DocTypes and linked records.
3. Confirm `Module Def` named **Addsol Sales Costing** has `app_name = erpnext_ui`.
   Confirm that PreDesign Cost, Operation Schedule Plan, the Cost Head and
   Operation Head masters, the Planning workspace, and all six Script Reports
   load from `erpnext_ui`. Review the SPA's Sales > Cost and Schedule area too.
4. If `addsol_devoltrans_custom` is installed, update its optional conversion
   callback import from either legacy path (`addsol_planning.events.predesign_cost`
   or `addsol_sales_costing.events.predesign_cost`) to
   `erpnext_ui.planning_events.predesign_cost` before removing the old app.
5. Only after those checks, uninstall `addsol_planning` from each site:

   ```sh
   bench --site <site> uninstall addsol_planning
   ```

6. Remove `addsol_planning` from the bench app list and deployment configuration,
   then remove its checkout from the bench. Do not delete the checkout before
   uninstalling: Frappe loads the app's hooks while uninstalling it.

Do not run `uninstall` before the migration and ownership check. Frappe's local
uninstall implementation deletes all DocTypes and linked records under each
Module Def still owned by the app.
