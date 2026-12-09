from django.urls import path

from apps.reports.export_views import ExportDataView, ExportPdfView, ExportPngView

urlpatterns = [
    path('pdf/', ExportPdfView.as_view(), name='export-pdf'),
    path('png/', ExportPngView.as_view(), name='export-png'),
    path('data/', ExportDataView.as_view(), name='export-data'),
]
