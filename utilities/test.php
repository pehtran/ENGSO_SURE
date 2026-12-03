<?php
require __DIR__ . '/vendor/autoload.php';
require __DIR__ . '/fpdf/tfpdf/tfpdf.php';
require __DIR__ . '/pdf_i18n.php';

// 1. Get the POST data
$payload = isset($_POST['payload']) ? $_POST['payload'] : null;

// 2. Decode the JSON into a PHP associative array
$data = json_decode($payload, true);

$L = sure_pdf_labels($data['lang'] ?? 'en');

class PDF extends tFPDF
{
    public $labels = [];

    function Header() {
        $this->Image(__DIR__ . '/../images/SURE_LOGO.png', 10, 10, 30);
        $this->Ln(10);
    }
    function Footer() {
        $this->SetY(-15);
        $this->SetFont('DejaVu', 'I', 8);
        $this->Cell(0, 10, sure_label($this->labels, 'page', ['n' => $this->PageNo()]), 0, 0, 'C');
    }
}

$pdf = new PDF();
sure_add_fonts($pdf);
$pdf->labels = $L;
$pdf->AddPage();

$pdf->SetFont('DejaVu', 'B', 16);
$pdf->Cell(0, 10, sure_label($L, 'results_title'), 0, 1, 'C');
$pdf->Ln(10);

if ($data) {
    $pdf->SetFont('DejaVu', '', 10);
    $exportDate = !empty($data['exportDate']) ? date('d.m.Y, H:i', strtotime($data['exportDate'])) : '';
    $pdf->Cell(0, 8, sure_label($L, 'generated') . ': ' . $exportDate, 0, 1);
    $pdf->Ln(4);

    // Competency summary table
    $pdf->SetFont('DejaVu', 'B', 14);
    $pdf->Cell(0, 10, sure_label($L, 'competency_summary'), 0, 1);

    $pdf->SetFont('DejaVu', 'B', 10);
    $pdf->SetFillColor(31, 58, 42);
    $pdf->SetTextColor(255, 255, 255);
    $pdf->Cell(70, 8, sure_label($L, 'col_competency'), 1, 0, 'L', true);
    $pdf->Cell(30, 8, sure_label($L, 'col_score'), 1, 0, 'C', true);
    $pdf->Cell(40, 8, sure_label($L, 'col_status'), 1, 0, 'C', true);
    $pdf->Cell(0, 8, sure_label($L, 'col_questions'), 1, 1, 'C', true);

    $pdf->SetFont('DejaVu', '', 10);
    $pdf->SetTextColor(0, 0, 0);
    $fill = false;
    $overallResults = $data['overallResults'] ?? [];
    foreach ($overallResults as $result) {
        $pdf->SetFillColor(245, 241, 229);
        $pdf->Cell(70, 8, txt($result['competency'] ?? ''), 1, 0, 'L', $fill);
        $pdf->Cell(30, 8, ($result['averageScore'] ?? '?') . ' / 5', 1, 0, 'C', $fill);
        $pdf->Cell(40, 8, txt($result['status'] ?? ''), 1, 0, 'C', $fill);
        $pdf->Cell(0, 8, (string)($result['questionCount'] ?? ''), 1, 1, 'C', $fill);
        $fill = !$fill;
    }
    $pdf->Ln(6);

    // Per-competency recommendation
    foreach ($overallResults as $result) {
        $pdf->SetFont('DejaVu', 'B', 11);
        $pdf->Cell(0, 8, txt($result['competency'] ?? '') . ':', 0, 1);
        $pdf->SetFont('DejaVu', '', 10);
        $pdf->MultiCell(0, 6, txt($result['recommendation'] ?? ''), 0, 'L');
        $pdf->Ln(2);
    }

    // Question-by-question detail, grouped by competency (questions arrive
    // in randomised quiz order, so group explicitly rather than relying on
    // consecutive entries sharing a competency).
    if (!empty($data['rawDetails'])) {
        $grouped = [];
        foreach ($data['rawDetails'] as $question) {
            $grouped[$question['Competency'] ?? 'Other'][] = $question;
        }

        $pdf->AddPage();
        $pdf->SetFont('DejaVu', 'B', 14);
        $pdf->Cell(0, 10, sure_label($L, 'question_details'), 0, 1);
        $pdf->Ln(2);

        $counter = 1;
        foreach ($grouped as $competency => $questions) {
            $pdf->SetFont('DejaVu', 'B', 12);
            $pdf->Cell(0, 8, txt($competency), 0, 1);

            foreach ($questions as $question) {
                $pdf->SetFont('DejaVu', '', 11);
                $text = $counter . '. ' . txt($question['Question_Text'] ?? 'Question');
                $pdf->MultiCell(0, 6, $text, 0, 'L');

                $answer = $question['Result'] ?? null;
                $pdf->SetFont('DejaVu', 'I', 10);
                $pdf->Cell(0, 6, sure_label($L, 'answer') . ': ' . ($answer !== null ? $answer . ' / 5' : sure_label($L, 'not_answered')), 0, 1);
                $pdf->Ln(2);
                $counter++;
            }
            $pdf->Ln(3);
        }
    }
} else {
    $pdf->SetFont('DejaVu', 'I', 12);
    $pdf->Cell(0, 10, sure_label($L, 'no_data'), 0, 1);
}

// 3. Output to Browser Tab
// 'I' = Inline (open in tab), 'SURE_results.pdf' = default filename
$pdf->Output('I', 'SURE_results.pdf');