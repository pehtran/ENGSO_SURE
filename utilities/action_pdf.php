<?php
require __DIR__ . '/vendor/autoload.php';
require __DIR__ . '/fpdf/tfpdf/tfpdf.php';
require __DIR__ . '/pdf_i18n.php';

// 1. Get the POST data - a single action object (see actions.json shape),
// posted from the modal's "Download PDF" button (sureGPVUE.js downloadActionPDF).
$payload = isset($_POST['payload']) ? $_POST['payload'] : null;
$data = json_decode($payload, true);

$L = sure_pdf_labels($data['lang'] ?? 'en');

// Same category ribbon colours used across the site (sureGPVUE.js /
// sureVUE.js categoryColors), duplicated here since PHP can't share the
// JS module directly.
$categoryColors = [
    'SOCIAL SUPPORT' => '#c2410c',
    'COACHING' => '#92400e',
    'FINANCIAL STABILITY' => '#4d7c0f',
    'PARTICIPATION' => '#047857',
    'FACILITIES' => '#0f766e',
    'GOVERNANCE' => '#be185d',
];

function hexToRgb($hex) {
    $hex = ltrim((string)$hex, '#');
    if (strlen($hex) !== 6) return [159, 199, 170]; // fallback: brand sage green
    return [hexdec(substr($hex, 0, 2)), hexdec(substr($hex, 2, 2)), hexdec(substr($hex, 4, 2))];
}

$category = $data['category'] ?? '';
$accent = hexToRgb($categoryColors[strtoupper($category)] ?? '#9fc7aa');

class PDF extends tFPDF
{
    public $accent = [159, 199, 170];
    public $labels = [];

    function Header() {
        $this->Image(__DIR__ . '/../images/SURE_LOGO.png', 10, 8, 24);
        $this->SetFont('DejaVu', 'B', 9);
        $this->SetTextColor($this->accent[0], $this->accent[1], $this->accent[2]);
        $this->SetXY(-70, 12);
        $this->Cell(60, 8, sure_label($this->labels, 'guide_header'), 0, 0, 'R');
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
        if ($this->GetY() > 260) $this->AddPage();
        $this->Ln(2);
        $this->SetFont('DejaVu', 'B', 11);
        $this->SetTextColor($this->accent[0], $this->accent[1], $this->accent[2]);
        $this->Cell(0, 8, mb_strtoupper($label, 'UTF-8'), 0, 1, 'L');
        $this->SetTextColor(35, 35, 35);
        $this->SetFont('DejaVu', '', 10.5);
        $this->Ln(1);
    }

    function BodyText($text) {
        $this->SetFont('DejaVu', '', 10.5);
        $this->SetTextColor(50, 50, 50);
        $this->MultiCell(0, 6, $text, 0, 'L');
    }

    function ListHeading($text) {
        if ($this->GetY() > 260) $this->AddPage();
        $this->Ln(1.5);
        $this->SetFont('DejaVu', 'B', 10.5);
        $this->SetTextColor(31, 58, 42);
        $this->MultiCell(0, 6, $text, 0, 'L');
        $this->SetFont('DejaVu', '', 10.5);
        $this->SetTextColor(50, 50, 50);
    }

    function ListItems($items, $numbered = false) {
        $this->SetFont('DejaVu', '', 10.5);
        $this->SetTextColor(50, 50, 50);
        $i = 1;
        foreach ($items as $item) {
            if ($this->GetY() > 265) $this->AddPage();
            $marker = $numbered ? ($i . '.') : "\u{2022}"; // bullet
            $x = $this->GetX();
            $y = $this->GetY();
            $this->Cell(7, 6, $marker);
            $this->SetXY($x + 7, $y);
            $this->MultiCell(0, 6, $item, 0, 'L');
            $this->Ln(0.5);
            $i++;
        }
    }
}

$pdf = new PDF();
sure_add_fonts($pdf);
$pdf->accent = $accent;
$pdf->labels = $L;
$pdf->AddPage();

if ($data) {
    $title = txt($data['title'] ?? sure_label($L, 'untitled'));

    // Category ribbon
    $pdf->SetFillColor($accent[0], $accent[1], $accent[2]);
    $pdf->SetTextColor(255, 255, 255);
    $pdf->SetFont('DejaVu', 'B', 9);
    $catLabel = mb_strtoupper($data['category_label'] ?? $category, 'UTF-8');
    $catWidth = $pdf->GetStringWidth($catLabel) + 8;
    $pdf->Cell($catWidth, 7, $catLabel, 0, 1, 'C', true);
    $pdf->Ln(3);

    // Title
    $pdf->SetTextColor(31, 58, 42);
    $pdf->SetFont('DejaVu', 'B', 18);
    $pdf->MultiCell(0, 9, $title, 0, 'L');
    $pdf->Ln(1);

    // Development area / crisis type / target group, as compact meta lines
    $meta = [];
    if (!empty($data['tags'])) $meta[] = sure_label($L, 'meta_stage') . ': ' . implode(', ', txtList($data['tags']));
    if (!empty($data['development_area'])) $meta[] = sure_label($L, 'meta_dev') . ': ' . implode(', ', txtList($data['development_area']));
    if (!empty($data['crysis_type'])) $meta[] = sure_label($L, 'meta_crisis') . ': ' . implode(', ', txtList($data['crysis_type']));
    if (!empty($data['target_group'])) $meta[] = sure_label($L, 'meta_target') . ': ' . implode(', ', txtList($data['target_group']));
    if ($meta) {
        $pdf->SetFont('DejaVu', 'I', 9);
        $pdf->SetTextColor(110, 110, 110);
        foreach ($meta as $line) {
            $pdf->MultiCell(0, 5, $line, 0, 'L');
        }
    }
    $pdf->Ln(3);

    if (!empty($data['overview'])) {
        $pdf->SectionLabel(sure_label($L, 'overview'));
        $pdf->BodyText(txt($data['overview']));
    }

    // Guidelines are grouped: [{ heading, items[] }]. A group with an empty
    // heading is just a plain bullet list.
    if (!empty($data['guidelines'])) {
        $pdf->SectionLabel(sure_label($L, 'guidelines'));
        foreach ($data['guidelines'] as $group) {
            if (!is_array($group)) continue;
            if (!empty($group['heading'])) {
                $pdf->ListHeading(txt($group['heading']));
            }
            if (!empty($group['items'])) {
                $pdf->ListItems(txtList($group['items']), false);
            }
        }
    }

    if (!empty($data['cooperation_guidance'])) {
        $pdf->SectionLabel(sure_label($L, 'cooperation_guidance'));
        $pdf->ListItems(txtList($data['cooperation_guidance']), false);
    }

    // case_examples is a list: one block per case.
    $cases = [];
    foreach ((is_array($data['case_examples'] ?? null) ? $data['case_examples'] : []) as $ce) {
        if (is_array($ce) && (!empty($ce['organization']) || !empty($ce['context']) || !empty($ce['key_approaches']) || !empty($ce['quote']) || !empty($ce['outcome']))) {
            $cases[] = $ce;
        }
    }

    // Mirror the modal's holding place: the section keeps its slot while the
    // action is still waiting on a case example from a project partner.
    if (!$cases) {
        $pdf->SectionLabel(sure_label($L, 'case_example'));
        $pdf->SetFont('DejaVu', 'I', 10);
        $pdf->SetTextColor(130, 130, 130);
        $pdf->MultiCell(0, 6, sure_label($L, 'case_pending'), 0, 'L');
        $pdf->Ln(1);
    }

    foreach ($cases as $ce) {
            $pdf->SectionLabel(sure_label($L, 'case_example'));

            if (!empty($ce['title'])) {
                $pdf->SetFont('DejaVu', 'B', 11.5);
                $pdf->SetTextColor(40, 40, 40);
                $pdf->MultiCell(0, 6.5, txt($ce['title']), 0, 'L');
            }
            if (!empty($ce['organization'])) {
                $orgLine = txt($ce['organization']) . (!empty($ce['location']) ? ' - ' . txt($ce['location']) : '');
                $pdf->SetFont('DejaVu', 'B', 10.5);
                $pdf->SetTextColor(40, 40, 40);
                $pdf->MultiCell(0, 6, $orgLine, 0, 'L');
            }
            if (!empty($ce['context'])) {
                $pdf->SetFont('DejaVu', 'I', 10);
                $pdf->SetTextColor(100, 100, 100);
                $pdf->MultiCell(0, 6, txt($ce['context']), 0, 'L');
            }
            $pdf->Ln(1);

            if (!empty($ce['key_approaches'])) {
                $pdf->ListItems(txtList($ce['key_approaches']), false);
            }
            if (!empty($ce['outcome'])) {
                $pdf->SetFont('DejaVu', 'I', 10);
                $pdf->SetTextColor(100, 100, 100);
                $pdf->MultiCell(0, 6, txt($ce['outcome']), 0, 'L');
                $pdf->Ln(1);
            }
            if (!empty($ce['quote'])) {
                $pdf->SetFont('DejaVu', 'I', 10.5);
                $pdf->SetTextColor(60, 60, 60);
                $pdf->MultiCell(0, 6, '"' . txt($ce['quote']) . '"', 0, 'L');
            }
            if (!empty($ce['links']) && is_array($ce['links'])) {
                $pdf->Ln(1);
                foreach ($ce['links'] as $link) {
                    if (empty($link['url'])) continue;
                    $pdf->SetFont('DejaVu', '', 9.5);
                    $pdf->SetTextColor(40, 40, 40);
                    $pdf->Write(5, txt($link['title'] ?? '') . ': ');
                    $pdf->SetFont('DejaVu', 'U', 9.5);
                    $pdf->SetTextColor(30, 90, 130);
                    $pdf->Write(5, txt($link['url']), $link['url']);
                    $pdf->Ln(6);
                }
            }
    }

    if (!empty($data['sources_and_resources'])) {
        $pdf->SectionLabel(sure_label($L, 'sources'));
        $pdf->SetFont('DejaVu', '', 10);
        foreach ($data['sources_and_resources'] as $src) {
            if ($pdf->GetY() > 265) $pdf->AddPage();
            $label = txt($src['title'] ?? '');
            $url = txt($src['url'] ?? '');
            $pdf->SetTextColor(40, 40, 40);
            $pdf->MultiCell(0, 6, $label, 0, 'L');
            if ($url) {
                $pdf->SetFont('DejaVu', 'U', 9.5);
                $pdf->SetTextColor(30, 90, 130);
                $pdf->Write(5, $url, $src['url']);
                $pdf->Ln(6);
                $pdf->SetFont('DejaVu', '', 10);
            }
            $pdf->Ln(1);
        }
    }
} else {
    $pdf->SetFont('DejaVu', 'I', 12);
    $pdf->Cell(0, 10, sure_label($L, 'no_data'), 0, 1);
}

$asciiTitle = @iconv('UTF-8', 'ASCII//TRANSLIT', (string)($data['title'] ?? 'action'));
$filenameBase = preg_replace('/[^A-Za-z0-9\-]+/', '_', strtolower(trim($asciiTitle !== false ? $asciiTitle : '')));
$filenameBase = trim($filenameBase, '_');
if ($filenameBase === '') $filenameBase = 'action_' . preg_replace('/[^0-9]/', '', (string)($data['id'] ?? ''));

// 'I' = Inline (open in tab)
$pdf->Output('I', $filenameBase . '.pdf');
