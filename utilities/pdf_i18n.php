<?php
// Shared helpers for the translated PDFs (test.php and action_pdf.php).
//
// Fixed PDF labels ("Overview", "Page 1", ...) come from the "pdf" section of
// i18n/ui/{lang}.json, falling back to English for any missing key. The page
// content itself arrives already translated in the POSTed payload.

const SURE_LANGUAGES = ['en', 'sv', 'de', 'pt', 'hr', 'sr', 'nl', 'it', 'fr', 'hu', 'mk'];

function sure_read_pdf_labels($lang) {
    $path = __DIR__ . '/../i18n/ui/' . $lang . '.json';
    if (!is_file($path)) return [];
    $json = json_decode(file_get_contents($path), true);
    $labels = is_array($json) && isset($json['pdf']) && is_array($json['pdf']) ? $json['pdf'] : [];
    return array_filter($labels, 'is_string');
}

function sure_pdf_labels($lang) {
    // Only whitelisted codes ever reach the file path.
    $lang = in_array($lang, SURE_LANGUAGES, true) ? $lang : 'en';
    $labels = sure_read_pdf_labels('en');
    if ($lang !== 'en') {
        $labels = array_merge($labels, array_filter(sure_read_pdf_labels($lang), 'strlen'));
    }
    return $labels;
}

// Label lookup with {placeholder} interpolation, mirroring i18n.js t().
function sure_label($labels, $key, $params = []) {
    $text = $labels[$key] ?? $key;
    foreach ($params as $name => $value) {
        $text = str_replace('{' . $name . '}', (string)$value, $text);
    }
    return $text;
}

// Unicode TrueType fonts so Croatian/Serbian/Hungarian diacritics and
// Macedonian Cyrillic render; the core Arial font is limited to Windows-1252.
function sure_add_fonts($pdf) {
    $pdf->AddFont('DejaVu', '', 'DejaVuSansCondensed.ttf', true);
    $pdf->AddFont('DejaVu', 'B', 'DejaVuSansCondensed-Bold.ttf', true);
    $pdf->AddFont('DejaVu', 'I', 'DejaVuSansCondensed-Oblique.ttf', true);
    $pdf->AddFont('DejaVu', 'BI', 'DejaVuSansCondensed-BoldOblique.ttf', true);
}

function txt($str) {
    return $str === null ? '' : (string)$str;
}

function txtList($items) {
    return array_map('txt', is_array($items) ? $items : []);
}
