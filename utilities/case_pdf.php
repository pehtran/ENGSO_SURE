<?php
require __DIR__ . '/vendor/autoload.php';
require __DIR__ . '/fpdf/tfpdf/tfpdf.php';
require __DIR__ . '/pdf_i18n.php';

// POSTed from the Good Practice Map's "Download PDF" button (sureMAP.js
// downloadPDF): one case from map/cases.json plus translated section labels.
$payload = isset($_POST['payload']) ? $_POST['payload'] : null;
$data = json_decode($payload, true);

$L = sure_pdf_labels($data['lang'] ?? 'en');

// Section labels arrive translated from the page; English fallbacks keep the
// PDF readable if a label is ever missing.
$defaults = [
    'fact_lead' => 'Lead organisation', 'fact_pilot_club' => 'Pilot sport club', 'fact_start' => 'Start date',
    'fact_duration' => 'Duration', 'fact_location' => 'Location', 'fact_sport' => 'Type of sport / activity',
    'fact_topics' => 'Key topics', 'target_groups' => 'Target groups', 'summary' => 'Summary',
    'actors' => 'Who cooperates with whom', 'roles' => 'Division of roles', 'barriers' => 'Barriers removed or reduced',
    'outcomes' => 'Documented outcomes', 'recommendations' => 'Practical recommendations',
    'resources' => 'Public evidence & implementation resources', 'website' => 'Website', 'contact' => 'Contact',
];
$sent = (isset($data['labels']) && is_array($data['labels'])) ? array_filter($data['labels'], 'is_string') : [];
$S = array_merge($defaults, $sent);

const ACCENT = [47, 93, 69];

class PDF extends tFPDF
{
    public $labels = [];

    function Header() {
        $this->Image(__DIR__ . '/../images/SURE_LOGO.png', 10, 8, 24);
        $this->SetFont('DejaVu', 'B', 9);
        $this->SetTextColor(ACCENT[0], ACCENT[1], ACCENT[2]);
        $this->SetXY(-80, 12);
        $this->Cell(70, 8, sure_label($this->labels, 'case_header'), 0, 0, 'R');
        $this->SetTextColor(0, 0, 0);
        $this->SetY(24);
    }

    function Footer() {
        $this->SetY(-15);
        $this->SetFont('DejaVu', 'I', 8);
        $this->SetTextColor(130, 130, 130);
        $this->Cell(0, 10, sure_label($this->labels, 'page', ['n' => $this->PageNo()]), 0, 0, 'C');
    }

    function SectionLabel($label) {
        if ($this->GetY() > 255) $this->AddPage();
        $this->Ln(3);
        $this->SetFont('DejaVu', 'B', 10.5);
        $this->SetTextColor(ACCENT[0], ACCENT[1], ACCENT[2]);
        $this->Cell(0, 7, mb_strtoupper($label, 'UTF-8'), 0, 1, 'L');
        $this->SetDrawColor(ACCENT[0], ACCENT[1], ACCENT[2]);
        $this->Line($this->GetX(), $this->GetY(), 200, $this->GetY());
        $this->Ln(2);
        $this->SetTextColor(45, 45, 45);
    }

    function SubLabel($label) {
        if ($this->GetY() > 262) $this->AddPage();
        $this->SetFont('DejaVu', 'B', 10);
        $this->SetTextColor(31, 58, 42);
        $this->MultiCell(0, 6, $label, 0, 'L');
        $this->SetTextColor(45, 45, 45);
    }

    function Body($text, $size = 10) {
        $this->SetFont('DejaVu', '', $size);
        $this->SetTextColor(45, 45, 45);
        $this->MultiCell(0, 5.6, $text, 0, 'L');
    }

    function Bullets($items) {
        $this->SetFont('DejaVu', '', 10);
        foreach ($items as $item) {
            if ($this->GetY() > 266) $this->AddPage();
            $x = $this->GetX();
            $y = $this->GetY();
            $this->Cell(6, 5.6, "\u{2022}");
            $this->SetXY($x + 6, $y);
            $this->MultiCell(0, 5.6, txt($item), 0, 'L');
            $this->Ln(0.8);
        }
    }

    function Fact($label, $value) {
        if ($value === '' || $value === null) return;
        if ($this->GetY() > 266) $this->AddPage();
        $this->SetFont('DejaVu', 'B', 9);
        $this->SetTextColor(92, 111, 99);
        $this->Cell(48, 5.6, $label, 0, 0, 'L');
        $this->SetFont('DejaVu', '', 9.5);
        $this->SetTextColor(35, 35, 35);
        $this->MultiCell(0, 5.6, txt($value), 0, 'L');
        $this->Ln(0.6);
    }
}

$pdf = new PDF();
sure_add_fonts($pdf);
$pdf->labels = $L;
$pdf->SetAutoPageBreak(true, 18);
$pdf->AddPage();

if ($data) {
    // Country line + title
    $pdf->SetFont('DejaVu', 'B', 9);
    $pdf->SetTextColor(138, 92, 7);
    $pdf->Cell(0, 6, mb_strtoupper(txt($data['country_name'] ?? '') . (!empty($data['place']) ? ' · ' . txt($data['place']) : ''), 'UTF-8'), 0, 1);
    $pdf->SetFont('DejaVu', 'B', 18);
    $pdf->SetTextColor(31, 58, 42);
    $pdf->MultiCell(0, 9, txt($data['title'] ?? sure_label($L, 'untitled')), 0, 'L');
    if (!empty($data['tag_labels'])) {
        $pdf->SetFont('DejaVu', 'I', 8.5);
        $pdf->SetTextColor(110, 110, 110);
        $pdf->MultiCell(0, 5, implode(' · ', txtList($data['tag_labels'])), 0, 'L');
    }
    $pdf->Ln(3);

    // First photo, scaled to the page width (kept within a sensible height).
    if (!empty($data['photos'][0]['src'])) {
        $rel = $data['photos'][0]['src'];
        $file = realpath(__DIR__ . '/../' . $rel);
        $imgRoot = realpath(__DIR__ . '/../map/img');
        // Only ever read images from map/img (the path comes from the client).
        if ($file && $imgRoot && strpos($file, $imgRoot) === 0 && is_file($file)) {
            [$w, $h] = getimagesize($file);
            $maxW = 190; $maxH = 85;
            $scale = min($maxW / $w, $maxH / $h);
            $pdf->Image($file, 10 + ($maxW - $w * $scale) / 2, $pdf->GetY(), $w * $scale, $h * $scale);
            $pdf->SetY($pdf->GetY() + $h * $scale + 4);
        }
    }

    // Key facts
    $pdf->Fact($S['fact_lead'], $data['lead'] ?? '');
    $pdf->Fact($S['fact_pilot_club'], $data['pilot_club'] ?? '');
    $pdf->Fact($S['fact_start'], $data['start'] ?? '');
    $pdf->Fact($S['fact_duration'], $data['duration'] ?? '');
    $pdf->Fact($S['fact_location'], $data['place'] ?? '');
    $pdf->Fact($S['fact_sport'], $data['sport_text'] ?? '');
    $pdf->Fact($S['fact_topics'], $data['topics'] ?? '');
    $pdf->Fact($S['target_groups'], $data['target_groups'] ?? '');

    if (!empty($data['summary'])) {
        $pdf->SectionLabel($S['summary']);
        $pdf->Body(txt($data['summary']), 10.5);
    }

    if (!empty($data['actors'])) {
        $pdf->SectionLabel($S['actors']);
        $pdf->Bullets($data['actors']);
    }
    if (!empty($data['roles'])) {
        $pdf->SectionLabel($S['roles']);
        $pdf->Bullets($data['roles']);
    }
    foreach (['barriers', 'outcomes', 'recommendations'] as $part) {
        if (!empty($data[$part])) {
            $pdf->SectionLabel($S[$part]);
            $pdf->Bullets($data[$part]);
        }
    }

    if (!empty($data['resources'])) {
        $pdf->SectionLabel($S['resources']);
        foreach ($data['resources'] as $r) {
            if ($pdf->GetY() > 264) $pdf->AddPage();
            $pdf->SetFont('DejaVu', '', 9.5);
            $pdf->SetTextColor(40, 40, 40);
            $title = txt($r['title'] ?? '');
            $url = txt($r['url'] ?? '');
            if ($title !== $url) $pdf->MultiCell(0, 5.4, $title, 0, 'L');
            if ($url) {
                $pdf->SetFont('DejaVu', 'U', 8.5);
                $pdf->SetTextColor(30, 90, 130);
                $pdf->Write(5, $url, $url);
                $pdf->Ln(5.5);
            }
            $pdf->Ln(1);
        }
    }

    $pdf->SectionLabel($S['website'] . ' / ' . $S['contact']);
    if (!empty($data['website'])) {
        $pdf->SetFont('DejaVu', 'U', 9.5);
        $pdf->SetTextColor(30, 90, 130);
        $pdf->Write(5.5, txt($data['website']), txt($data['website']));
        $pdf->Ln(7);
    }
    if (!empty($data['contact'])) {
        $pdf->Body(txt($data['contact']), 9.5);
    }
} else {
    $pdf->SetFont('DejaVu', 'I', 12);
    $pdf->Cell(0, 10, sure_label($L, 'no_data'), 0, 1);
}

$asciiTitle = @iconv('UTF-8', 'ASCII//TRANSLIT', (string)($data['title'] ?? 'good-practice'));
$filenameBase = trim(preg_replace('/[^A-Za-z0-9\-]+/', '_', strtolower($asciiTitle !== false ? $asciiTitle : '')), '_');
if ($filenameBase === '') $filenameBase = 'good_practice';

$pdf->Output('I', $filenameBase . '.pdf');
