// SPDX-License-Identifier: GPL-3.0-or-later
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};

pub const FORMATS: [&str; 14] = [
    "",
    "QR_CODE",
    "CODE_128",
    "EAN_13",
    "EAN_8",
    "CODE_39",
    "CODE_93",
    "CODABAR",
    "ITF",
    "UPC_A",
    "UPC_E",
    "AZTEC",
    "DATA_MATRIX",
    "PDF_417",
];

#[derive(Default, Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Wallet {
    pub cards: Vec<Card>,
    pub groups: Vec<String>,
}

#[derive(Default, Clone, Copy, Debug, Eq, PartialEq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    #[default]
    Front,
    Back,
    Icon,
}

impl Side {
    pub const ALL: [Self; 3] = [Self::Front, Self::Back, Self::Icon];

    pub fn title(self) -> &'static str {
        match self {
            Self::Front => "表面",
            Self::Back => "裏面",
            Self::Icon => "アイコン",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Card {
    pub id: u32,
    pub store: String,
    pub note: String,
    pub cardid: String,
    pub barcodeid: String,
    pub barcodetype: String,
    pub barcodeencoding: String,
    pub balance: String,
    pub balancetype: String,
    pub validfrom: String,
    pub expiry: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) validfrom_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(super) expiry_ms: Option<i64>,
    pub headercolor: i32,
    pub starstatus: bool,
    pub archive: bool,
    pub lastused: i64,
    pub groups: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub photos: BTreeMap<Side, String>,
}

impl Default for Card {
    fn default() -> Self {
        Self {
            id: 0,
            store: String::new(),
            note: String::new(),
            cardid: String::new(),
            barcodeid: String::new(),
            barcodetype: String::new(),
            barcodeencoding: "UTF-8".into(),
            balance: "0".into(),
            balancetype: String::new(),
            validfrom: String::new(),
            expiry: String::new(),
            validfrom_ms: None,
            expiry_ms: None,
            headercolor: 0xff006a66u32 as i32,
            starstatus: false,
            archive: false,
            lastused: 0,
            groups: Vec::new(),
            photos: BTreeMap::new(),
        }
    }
}

fn valid_date(value: &str) -> bool {
    let b = value.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let number = |bytes: &[u8]| {
        if bytes.iter().all(u8::is_ascii_digit) {
            bytes.iter().fold(0, |n, b| 10 * n + u32::from(b - b'0'))
        } else {
            0
        }
    };
    let (year, month, day) = (number(&b[..4]), number(&b[5..7]), number(&b[8..]));
    let days = match month {
        2 if year.is_multiple_of(400) || (year.is_multiple_of(4) && !year.is_multiple_of(100)) => {
            29
        }
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => return false,
    };
    year > 0 && (1..=days).contains(&day)
}

// 浮動小数点を経由せず、整数と小数部の桁数に分ける。
const BALANCE_ERROR: &str = "残高の数値または桁数を確認してください";

fn scaled(value: i128, places: u32) -> Result<i128, String> {
    10i128
        .checked_pow(places)
        .and_then(|factor| value.checked_mul(factor))
        .ok_or_else(|| BALANCE_ERROR.into())
}

fn decimal(value: &str) -> Result<(i128, u32), String> {
    let value = value.trim();
    let (mantissa, exponent) = match value.split_once(['e', 'E']) {
        Some((m, e)) => (m, e.parse::<i32>().map_err(|_| BALANCE_ERROR)?),
        None => (value, 0),
    };
    let (_, fraction) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    if !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return Err(BALANCE_ERROR.into());
    }
    let units = mantissa
        .replace('.', "")
        .parse::<i128>()
        .map_err(|_| BALANCE_ERROR)?;
    let places = fraction.len() as i64 - i64::from(exponent);
    match places {
        -38..=-1 => Ok((scaled(units, (-places) as u32)?, 0)),
        0..=38 => Ok((units, places as u32)),
        _ => Err(BALANCE_ERROR.into()),
    }
}

fn add_groups(target: &mut Vec<String>, groups: &[String]) {
    for group in groups {
        if !target.contains(group) {
            target.push(group.clone());
        }
    }
}

fn normalize_groups(groups: &mut Vec<String>) -> Result<(), String> {
    let mut unique = BTreeSet::new();
    for group in groups.iter_mut() {
        *group = group.trim().to_owned();
        if group.is_empty() {
            return Err("グループ名を入力してください".into());
        }
    }
    groups.retain(|name| unique.insert(name.clone()));
    Ok(())
}

impl Card {
    pub fn can_present(&self) -> bool {
        !self.barcodetype.is_empty()
            && FORMATS.contains(&self.barcodetype.as_str())
            && matches!(self.barcodeencoding.as_str(), "UTF-8" | "ISO-8859-1")
    }

    fn normalize(&mut self) -> Result<(), String> {
        self.store = self.store.trim().to_owned();
        if self.store.is_empty() {
            return Err("店舗名を入力してください".into());
        }
        // カード番号とバーコードの値は前後の空白も含めて保持する。
        if self.cardid.trim().is_empty() {
            return Err("カード番号を入力してください".into());
        }
        // 本家で保存できる形式は、描画できない場合もバックアップに戻せるように保持する。
        if !FORMATS.contains(&self.barcodetype.as_str())
            && !matches!(
                self.barcodetype.as_str(),
                "MAXICODE" | "RSS_14" | "RSS_EXPANDED"
            )
        {
            return Err("対応していないバーコード形式です".into());
        }
        if !matches!(
            self.barcodeencoding.as_str(),
            "UTF-8" | "ISO-8859-1" | "US-ASCII" | "UTF-16" | "UTF-16LE" | "UTF-16BE"
        ) {
            return Err("対応していない文字コードです".into());
        }
        self.balance = self.balance.trim().to_owned();
        if self.balance.is_empty() {
            self.balance = "0".into();
        }
        decimal(&self.balance)?;
        self.balancetype = self.balancetype.trim().to_ascii_uppercase();
        if !self.balancetype.is_empty()
            && (self.balancetype.len() != 3
                || !self.balancetype.bytes().all(|b| b.is_ascii_uppercase()))
        {
            return Err("通貨はJPYなどの英字3文字で入力してください".into());
        }
        for date in [&mut self.validfrom, &mut self.expiry] {
            *date = date.trim().to_owned();
            if !date.is_empty() && !valid_date(date) {
                return Err("日付はYYYY-MM-DD形式で入力してください".into());
            }
        }
        if !self.expiry.is_empty() && self.validfrom > self.expiry {
            return Err("有効期限を開始日以降にしてください".into());
        }
        normalize_groups(&mut self.groups)
    }

    pub fn adjust(&mut self, delta: &str) -> Result<(), String> {
        let (amount, a) = decimal(&self.balance)?;
        let (change, b) = decimal(delta)?;
        let places = a.max(b);
        let sum = scaled(amount, places - a)?
            .checked_add(scaled(change, places - b)?)
            .ok_or(BALANCE_ERROR)?;
        let mut digits = format!(
            "{:0width$}",
            sum.unsigned_abs(),
            width = places as usize + 1
        );
        if places > 0 {
            digits.insert(digits.len() - places as usize, '.');
            digits.truncate(digits.trim_end_matches('0').trim_end_matches('.').len());
        }
        if sum < 0 {
            digits.insert(0, '-');
        }
        self.balance = digits;
        Ok(())
    }

    pub fn status(&self, today: &str) -> &'static str {
        if today.is_empty() {
            return "";
        }
        if !self.expiry.is_empty() && self.expiry.as_str() < today {
            "期限切れ"
        } else if self.validfrom.as_str() > today {
            "開始前"
        } else {
            ""
        }
    }

    // 端末ごとに異なるIDや、利用日時・整理状態の変更だけではカードを複製しない。
    fn identity(&self) -> impl Ord + '_ {
        (
            &self.store,
            &self.cardid,
            &self.barcodeid,
            &self.barcodetype,
            &self.barcodeencoding,
            &self.note,
            (&self.validfrom, self.validfrom_ms),
            (&self.expiry, self.expiry_ms),
            &self.balance,
            &self.balancetype,
            self.headercolor,
            &self.photos,
        )
    }
}

// CatimaのカードIDは符号付き32ビット。上限に達したら空き番号を使う。
const MAX_ID: u32 = i32::MAX as u32;

fn available_ids(used: BTreeSet<u32>) -> impl Iterator<Item = u32> {
    let last = used.last().copied().unwrap_or(0).min(MAX_ID);
    (last + 1..=MAX_ID)
        .chain(1..=last)
        .filter(move |id| !used.contains(id))
}

fn push_kana_mark(result: &mut String, mark: char) {
    let (plain, voiced) = if matches!(mark, '\u{3099}' | '゛') {
        (
            "うかきくけこさしすせそたちつてとはひふへほわゐゑをゝ",
            "ゔがぎぐげござじずぜぞだぢづでどばびぶべぼヷヸヹヺゞ",
        )
    } else {
        ("はひふへほ", "ぱぴぷぺぽ")
    };
    if let Some(last) = result.chars().next_back()
        && let Some((_, joined)) = plain.chars().zip(voiced.chars()).find(|&(c, _)| c == last)
    {
        result.pop();
        result.push(joined);
    } else {
        result.push(mark);
    }
}

// 番号や店名そのものは変更せず、検索用の文字列だけを揃える。
fn search_text(value: &str) -> String {
    if value.is_ascii() {
        return value.to_ascii_lowercase();
    }
    let mut result = String::with_capacity(value.len());
    for ch in value.chars() {
        match ch {
            '！'..='～' => result.push(((ch as u32 - 0xfee0) as u8 as char).to_ascii_lowercase()),
            'ァ'..='ヶ' | 'ヽ' | 'ヾ' => {
                result.push(char::from_u32(ch as u32 - 0x60).unwrap_or(ch))
            }
            '｡'..='ﾝ' => {
                const KANA: [char; 61] = [
                    '。', '「', '」', '、', '・', 'を', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ', 'ゃ', 'ゅ',
                    'ょ', 'っ', 'ー', 'あ', 'い', 'う', 'え', 'お', 'か', 'き', 'く', 'け', 'こ',
                    'さ', 'し', 'す', 'せ', 'そ', 'た', 'ち', 'つ', 'て', 'と', 'な', 'に', 'ぬ',
                    'ね', 'の', 'は', 'ひ', 'ふ', 'へ', 'ほ', 'ま', 'み', 'む', 'め', 'も', 'や',
                    'ゆ', 'よ', 'ら', 'り', 'る', 'れ', 'ろ', 'わ', 'ん',
                ];
                result.push(KANA[ch as usize - '｡' as usize]);
            }
            'ﾞ' | '\u{3099}' => push_kana_mark(&mut result, '\u{3099}'),
            'ﾟ' | '\u{309a}' => push_kana_mark(&mut result, '\u{309a}'),
            '゛' | '゜' => push_kana_mark(&mut result, ch),
            // 長いメモで頻出するひらがなと漢字は大小文字の変換が不要。
            '\u{3041}'..='\u{309f}' | '\u{3400}'..='\u{4dbf}' | '\u{4e00}'..='\u{9fff}' => {
                result.push(ch)
            }
            ch if ch.is_ascii() => result.push(ch.to_ascii_lowercase()),
            _ => result.extend(ch.to_lowercase()),
        }
    }
    result
}

fn number_separator(ch: char) -> bool {
    // 日本語キーボードでは横線が長音符になることがある。
    ch.is_whitespace() || matches!(ch, '-' | '‐'..='―' | '−' | 'ー')
}

// 「は」の直後に半濁点が続く場合は、結合した「ぱ」で検索する。
fn matches_as_is(value: &str, query: &str) -> bool {
    const MARKS: [char; 6] = ['\u{3099}', '\u{309a}', 'ﾞ', 'ﾟ', '゛', '゜'];
    value
        .split_once(query)
        .is_some_and(|(_, rest)| !rest.starts_with(MARKS) && !query.starts_with(MARKS))
}

fn number_matches(value: &str, query: &str, compact: Option<&str>) -> bool {
    if value.is_empty() {
        return false;
    }
    if let Some(part) = compact {
        let mut number = search_text(value);
        if !number.bytes().all(|b| b.is_ascii_alphanumeric()) {
            number.retain(|ch| !number_separator(ch));
        }
        return number.contains(part);
    }
    matches_as_is(value, query) || search_text(value).contains(query)
}

// 入力中に必要になったメモだけ表記を揃え、次の文字でも使う。
#[derive(Default)]
pub struct NoteSearch(RefCell<BTreeMap<u32, String>>);

impl NoteSearch {
    fn matches(&self, card: &Card, query: &str) -> bool {
        if card.note.is_empty() {
            return false;
        }
        let mut notes = self.0.borrow_mut();
        if let Some(note) = notes.get(&card.id) {
            return note.contains(query);
        }
        if matches_as_is(&card.note, query) {
            return true;
        }
        let note = search_text(&card.note);
        let found = note.contains(query);
        notes.insert(card.id, note);
        found
    }
}

impl Wallet {
    pub fn get(&self, id: u32) -> Option<&Card> {
        self.cards.iter().find(|c| c.id == id)
    }

    pub fn get_mut(&mut self, id: u32) -> Option<&mut Card> {
        self.cards.iter_mut().find(|c| c.id == id)
    }

    pub fn save(&mut self, mut card: Card) -> Result<u32, String> {
        card.normalize()?;
        let index = if card.id == 0 {
            card.id = available_ids(self.cards.iter().map(|c| c.id).collect())
                .next()
                .ok_or("カードが多すぎます")?;
            None
        } else {
            Some(
                self.cards
                    .iter()
                    .position(|c| c.id == card.id)
                    .ok_or("カードが見つかりません")?,
            )
        };
        let id = card.id;
        add_groups(&mut self.groups, &card.groups);
        match index {
            Some(index) => {
                let previous = &self.cards[index];
                if previous.validfrom != card.validfrom {
                    card.validfrom_ms = None;
                }
                if previous.expiry != card.expiry {
                    card.expiry_ms = None;
                }
                self.cards[index] = card;
            }
            None => self.cards.push(card),
        }
        Ok(id)
    }

    pub fn merge(&mut self, mut incoming: Wallet) -> Result<usize, String> {
        enum Destination {
            Existing(usize),
            New(u32),
        }

        // 不正な行が途中にあっても既存データを変更しない。
        let mut groups = self.groups.clone();
        groups.extend(incoming.groups);
        for card in &mut incoming.cards {
            if card.id > MAX_ID {
                return Err("カードのIDが大きすぎます".into());
            }
            card.normalize()?;
            groups.extend(card.groups.iter().cloned());
        }
        normalize_groups(&mut groups)?;

        // 同じ内容でも別IDなら別のカード。先にIDまで合う組を確保し、
        // 過去にIDを振り直したカードも1枚につき1回だけ照合する。
        let mut available: BTreeMap<_, BTreeMap<u32, usize>> = BTreeMap::new();
        for (i, card) in self.cards.iter().enumerate() {
            available
                .entry(card.identity())
                .or_default()
                .insert(card.id, i);
        }
        let mut matched = BTreeMap::new();
        for card in &incoming.cards {
            if let Some(i) = available
                .get_mut(&card.identity())
                .and_then(|ids| ids.remove(&card.id))
            {
                matched.insert((card.id, card.identity()), i);
            }
        }
        let mut taken: BTreeSet<_> = self.cards.iter().map(|c| c.id).collect();
        let mut ids = available_ids(
            taken
                .iter()
                .copied()
                .chain(incoming.cards.iter().map(|card| card.id))
                .collect(),
        );
        let mut added = 0;
        let mut destinations = Vec::with_capacity(incoming.cards.len());
        for card in &incoming.cards {
            let key = (card.id, card.identity());
            let existing = matched.get(&key).copied().or_else(|| {
                available
                    .get_mut(&card.identity())?
                    .pop_first()
                    .map(|(_, i)| i)
            });
            if let Some(i) = existing {
                matched.insert(key, i);
                destinations.push(Destination::Existing(i));
            } else {
                let id = if card.id != 0 && taken.insert(card.id) {
                    card.id
                } else {
                    ids.next().ok_or("カードが多すぎます")?
                };
                matched.insert(key, self.cards.len() + added);
                added += 1;
                destinations.push(Destination::New(id));
            }
        }
        drop(matched);
        drop(available);
        self.groups = groups;
        for (mut card, dest) in incoming.cards.into_iter().zip(destinations) {
            match dest {
                Destination::Existing(i) => add_groups(&mut self.cards[i].groups, &card.groups),
                Destination::New(id) => {
                    card.id = id;
                    self.cards.push(card);
                }
            }
        }
        Ok(added)
    }

    pub fn rename_group(&mut self, from: &str, to: &str) -> Result<(), String> {
        if to.trim().is_empty() && (from.is_empty() || !to.is_empty()) {
            return Err("グループ名を入力してください".into());
        }
        let to = to.trim();
        if from != to && self.groups.iter().any(|g| g == to) {
            return Err("同じ名前のグループがあります".into());
        }
        if from.is_empty() {
            self.groups.push(to.into());
            return Ok(());
        }
        if !self.groups.iter().any(|g| g == from) {
            return Err("グループが見つかりません".into());
        }
        let update = |groups: &mut Vec<String>| {
            if to.is_empty() {
                groups.retain(|g| g != from);
            } else if let Some(group) = groups.iter_mut().find(|g| *g == from) {
                *group = to.into();
            }
        };
        update(&mut self.groups);
        for card in &mut self.cards {
            update(&mut card.groups);
        }
        Ok(())
    }

    pub fn visible(
        &self,
        query: &str,
        notes: &NoteSearch,
        group: &str,
        archived: bool,
        starred: bool,
        order: u8,
    ) -> Vec<&Card> {
        let query = search_text(query.trim());
        let words: Vec<_> = query
            .split_whitespace()
            .map(|q| {
                let compact = q.replace(number_separator, "");
                let code =
                    !compact.is_empty() && compact.bytes().all(|b| b.is_ascii_alphanumeric());
                (q, code.then_some(compact))
            })
            .collect();
        let mut cards: Vec<_> = self
            .cards
            .iter()
            .filter(|c| c.archive == archived && (!starred || c.starstatus))
            .filter(|c| group.is_empty() || c.groups.iter().any(|g| g == group))
            .map(|card| (card, search_text(&card.store)))
            .filter(|(c, name)| {
                words.iter().all(|&(q, ref compact)| {
                    name.contains(q)
                        || number_matches(&c.cardid, q, compact.as_deref())
                        || number_matches(&c.barcodeid, q, compact.as_deref())
                        || notes.matches(c, q)
                        || c.groups
                            .iter()
                            .any(|field| matches_as_is(field, q) || search_text(field).contains(q))
                })
            })
            .collect();
        cards.sort_by(|(a, name_a), (b, name_b)| {
            b.starstatus
                .cmp(&a.starstatus)
                .then_with(|| match order {
                    1 => b.lastused.cmp(&a.lastused),
                    2 => a
                        .expiry
                        .is_empty()
                        .cmp(&b.expiry.is_empty())
                        .then_with(|| a.expiry.cmp(&b.expiry)),
                    3 => b.id.cmp(&a.id),
                    _ => Ordering::Equal,
                })
                .then_with(|| name_a.cmp(name_b))
                .then_with(|| a.id.cmp(&b.id))
        });
        cards.into_iter().map(|(card, _)| card).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn card(store: &str) -> Card {
        Card {
            store: store.into(),
            cardid: "00123".into(),
            ..Card::default()
        }
    }

    #[test]
    fn search_normalizes_mixed_scripts_without_dropping_combining_marks() {
        assert_eq!(
            search_text("メモＡＢ１！ 水㐀İÅẞ③"),
            "めもab1! 水㐀i\u{307}åß③"
        );
        let japanese: String = ('\u{3041}'..='\u{309f}')
            .chain('\u{3400}'..='\u{4dbf}')
            .chain('\u{4e00}'..='\u{9fff}')
            .collect();
        assert_eq!(search_text(&japanese), japanese.to_lowercase());
    }

    #[test]
    fn search_ignores_kana_case_width_and_card_number_separators() {
        let mut wallet = Wallet::default();
        let mut c = card("ＡＢＣカフェ");
        c.cardid = "００１-２３ ４".into();
        c.barcodeid = "0098-76".into();
        c.groups = vec!["休日のかいもの".into()];
        c.note = "Point".into();
        wallet.save(c.clone()).unwrap();
        let notes = NoteSearch::default();
        let matches = |q| wallet.visible(q, &notes, "", false, false, 0).len();
        assert_eq!(matches("abcかふぇ ００１２３４"), 1);
        assert_eq!(matches("カイモノ ｐｏｉｎｔ ００-９８７６"), 1);
        assert_eq!(matches("0012345"), 0);
        assert_eq!(wallet.cards[0].cardid, c.cardid);
        assert_eq!(wallet.cards[0].store, c.store);
    }

    #[test]
    fn search_matches_formatted_card_and_barcode_numbers_without_changing_text() {
        let mut wallet = Wallet::default();
        let mut c = card("コーヒー");
        c.cardid = "Ab-０００ 123".into();
        c.barcodeid = "９１２–３４５６".into();
        c.note = "XY-Z".into();
        wallet.save(c).unwrap();
        let notes = NoteSearch::default();
        let matches = |q: &str| wallet.visible(q, &notes, "", false, false, 0).len();
        for query in [
            "AB000123",
            "ａｂー０００－１２３",
            "abｰ000123",
            "9123456",
            "912—3456",
            "１２―３４",
        ] {
            assert_eq!(matches(query), 1, "{query}");
        }
        for query in ["AB00123", "ab000124", "AB/000123", "こひ", "xyz", "xyz-"] {
            assert_eq!(matches(query), 0, "{query}");
        }
        for separator in ["-", "－", "–", "—", "―", "‐", "‑", "‒", "−", "ー", "ｰ"]
        {
            assert_eq!(
                matches(&format!("ＡＢ{separator}０００１２３")),
                1,
                "{separator}"
            );
        }
        assert_eq!(wallet.cards[0].cardid, "Ab-０００ 123");
        assert_eq!(wallet.cards[0].barcodeid, "９１２–３４５６");
    }

    #[test]
    fn search_matches_half_width_kana_and_combining_marks() {
        assert_eq!(search_text("ｳﾞｨﾚｯｼﾞ･ﾊﾟｰｸ"), "ゔぃれっじ・ぱーく");
        assert_eq!(search_text("く\u{3099}るーふ\u{309a}"), "ぐるーぷ");
        assert_eq!(search_text("カ\u{3099}ラス うﾞ"), "がらす ゔ");
        assert_eq!(search_text("わ\u{3099}をﾞ"), search_text("ヷヺ"));
        assert!(!matches_as_is("かﾞ", "か"));
        assert!(!matches_as_is("は\u{309a}ん", "\u{309a}"));
        assert_eq!(search_text("ﾞﾟお\u{3099}"), "\u{3099}\u{309a}お\u{3099}");
        assert_ne!(search_text("ｶ"), search_text("ｶﾞ"));
        assert_ne!(search_text("ﾊﾞ"), search_text("ﾊﾟ"));
    }

    #[test]
    fn search_joins_spacing_marks_only_after_matching_kana() {
        assert_eq!(
            search_text("ヘ゛ーカリー は゜ん ｸ゛ﾙｰﾌ゜"),
            "べーかりー ぱん ぐるーぷ"
        );
        assert_eq!(search_text("゛゜い゛か゜"), "゛゜い゛か゜");
        assert!(!matches_as_is("き゛ふと", "き"));
        assert!(!matches_as_is("ふ゜りん", "ふ"));
    }

    #[test]
    fn allocated_ids_can_be_read_by_android_even_after_the_largest_id() {
        let mut wallet = Wallet::default();
        let imported = |name, id| Card { id, ..card(name) };
        let max = i32::MAX as u32;
        wallet
            .merge(Wallet {
                cards: vec![imported("既存", 1), imported("最大", max)],
                groups: vec![],
            })
            .unwrap();
        let id = wallet.save(card("新しい店")).unwrap();
        assert_eq!(id, 2);
        let incoming = Wallet {
            cards: vec![imported("同じID", max), imported("後から来る店", 3)],
            groups: vec![],
        };
        assert_eq!(wallet.merge(incoming.clone()), Ok(2));
        assert_eq!(wallet.get(3).unwrap().store, "後から来る店");
        assert_eq!(wallet.get(4).unwrap().store, "同じID");
        assert_eq!(wallet.merge(incoming), Ok(0));
        assert!(wallet.cards.iter().all(|c| (1..=max).contains(&c.id)));
    }

    #[test]
    fn edit_and_reload_preserve_ids_and_codes() {
        let mut wallet = Wallet::default();
        let id = wallet.save(card(" first ")).unwrap();
        let mut edited = wallet.get(id).unwrap().clone();
        assert_eq!(edited.store, "first");
        edited.barcodeid = " ABC ".into();
        edited.barcodeencoding = "ISO-8859-1".into();
        edited.barcodetype = "CODE_128".into();
        edited.note = "メモ\n次の行".into();
        edited.headercolor = -123456;
        wallet.save(edited.clone()).unwrap();
        assert_eq!(wallet.cards.len(), 1);
        let bytes = serde_json::to_vec(&wallet).unwrap();
        let restored: Wallet = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(restored.get(id), Some(&edited));
        assert_ne!(id, wallet.save(card("second")).unwrap());
    }

    #[test]
    fn invalid_edits_and_imports_leave_the_wallet_unchanged() {
        let mut wallet = Wallet::default();
        let id = wallet.save(card("元の店")).unwrap();
        let original = wallet.clone();
        let mut invalid = card("不正な日付");
        invalid.id = id;
        invalid.expiry = "2026-02-29".into();
        assert!(wallet.save(invalid.clone()).is_err());
        assert!(
            wallet
                .merge(Wallet {
                    groups: vec!["新規".into()],
                    cards: vec![card("別の店"), invalid],
                })
                .is_err()
        );
        assert!(wallet.save(card("   ")).is_err());
        assert!(
            wallet
                .save(Card {
                    id: 99,
                    ..card("新規")
                })
                .is_err()
        );
        assert_eq!(wallet, original);
    }

    #[test]
    fn repeated_imports_link_groups_without_overwriting_local_data() {
        let mut wallet = Wallet::default();
        let id = wallet.save(card("東京")).unwrap();
        let mut other = card("京都");
        other.id = id;
        other.groups = vec!["買い物".into()];
        let mut extra = other.clone();
        extra.groups = vec!["関西".into()];
        let backup = Wallet {
            cards: vec![other, extra],
            groups: vec!["空".into()],
        };
        assert_eq!(wallet.merge(backup.clone()), Ok(1));
        wallet.cards[1].lastused = 1730493369;
        wallet.cards[1].starstatus = true;
        assert_eq!(wallet.merge(backup), Ok(0));
        assert_eq!(wallet.groups, ["空", "買い物", "関西"]);
        assert_eq!(wallet.get(id).unwrap().store, "東京");
        assert_ne!(wallet.cards[1].id, id);
        assert_eq!(wallet.cards[1].groups, ["買い物", "関西"]);
        assert!(wallet.cards[1].starstatus);
        assert_eq!(wallet.cards[1].lastused, 1730493369);
    }

    #[test]
    fn restore_keeps_identical_cards_with_distinct_ids_and_states() {
        let active = Card {
            id: 42,
            starstatus: true,
            lastused: 100,
            groups: vec!["仕事".into()],
            ..card("鉄道")
        };
        let archived = Card {
            id: 9,
            starstatus: false,
            archive: true,
            lastused: 17,
            groups: vec!["旅行".into()],
            ..active.clone()
        };
        let backup = Wallet {
            cards: vec![archived, active],
            groups: vec!["仕事".into(), "旅行".into()],
        };
        let mut wallet = Wallet::default();
        assert_eq!(wallet.merge(backup.clone()), Ok(2));
        assert_eq!(wallet, backup);
        assert_eq!(wallet.merge(backup.clone()), Ok(0));
        assert_eq!(wallet, backup);
        assert_eq!(wallet.save(card("書店")), Ok(43));
    }

    #[test]
    fn same_id_matches_take_priority_over_content_only_matches() {
        let mut wallet = Wallet::default();
        let occupied = wallet.save(card("書店")).unwrap();
        let exact = wallet.save(card("鉄道")).unwrap();
        let backup = Wallet {
            cards: vec![
                Card {
                    id: occupied,
                    archive: true,
                    groups: vec!["旅行".into()],
                    ..card("鉄道")
                },
                Card {
                    id: exact,
                    groups: vec!["仕事".into()],
                    ..card("鉄道")
                },
            ],
            groups: vec![],
        };
        assert_eq!(wallet.merge(backup.clone()), Ok(1));
        assert_eq!(wallet.get(occupied).unwrap().store, "書店");
        assert_eq!(wallet.get(exact).unwrap().groups, ["仕事"]);
        assert_eq!(wallet.cards[2].groups, ["旅行"]);
        assert!(wallet.cards[2].archive);
        let merged = wallet.clone();
        assert_eq!(wallet.merge(backup), Ok(0));
        assert_eq!(wallet, merged);
    }

    #[test]
    fn group_changes_keep_memberships_consistent() {
        let mut wallet = Wallet::default();
        wallet.rename_group("", " A ").unwrap();
        let mut member = card("書店");
        member.groups = vec!["A".into(), "A".into(), "B".into()];
        wallet.save(member).unwrap();
        assert!(wallet.rename_group("A", "B").is_err());
        assert!(wallet.rename_group("A", "  ").is_err());
        wallet.rename_group("A", "本").unwrap();
        assert_eq!(wallet.cards[0].groups, ["本", "B"]);
        wallet.rename_group("本", "").unwrap();
        assert_eq!(wallet.groups, ["B"]);
        assert_eq!(wallet.cards[0].groups, ["B"]);
    }

    #[test]
    fn validity_includes_the_start_and_end_dates() {
        let mut c = card("イベント");
        c.validfrom = "2028-02-29".into();
        c.expiry = "2028-03-01".into();
        c.normalize().unwrap();
        assert_eq!(c.status("2028-02-28"), "開始前");
        assert_eq!(c.status("2028-02-29"), "");
        assert_eq!(c.status("2028-03-01"), "");
        assert_eq!(c.status("2028-03-02"), "期限切れ");
        for date in ["2028-02-01", "2028-04-31", "2100-02-29", "2028-02-あ"] {
            c.expiry = date.into();
            assert!(c.normalize().is_err());
        }
    }

    #[test]
    fn decimal_adjustments_are_exact_and_invalid_amounts_are_atomic() {
        let mut c = card("書店");
        c.balance = "0.10".into();
        c.adjust("+0.2").unwrap();
        assert_eq!(c.balance, "0.3");
        c.adjust("-3.01E-1").unwrap();
        assert_eq!(c.balance, "-0.001");
        c.adjust(".001").unwrap();
        assert_eq!(c.balance, "0");
        c.adjust("9007199254740993").unwrap();
        c.adjust("-0.01").unwrap();
        assert_eq!(c.balance, "9007199254740992.99");
        for value in ["NaN", "", "1.2.3", "1e9999999", "+", "1e-99999999"] {
            assert!(c.adjust(value).is_err());
            assert_eq!(c.balance, "9007199254740992.99");
        }
        c.balance = i128::MAX.to_string();
        assert!(c.adjust("1").is_err());
        assert_eq!(c.balance, i128::MAX.to_string());
    }

    #[test]
    fn filter_and_sort_keep_favorites_first_and_undated_cards_last() {
        let mut wallet = Wallet::default();
        for name in ["Books", "Zoo", "Art", "Cafe", "Hotel"] {
            wallet.save(card(name)).unwrap();
        }
        wallet.cards[0].expiry = "2028-03-01".into();
        wallet.cards[0].groups = vec!["本".into()];
        wallet.cards[0].note = "週末".into();
        wallet.cards[1].starstatus = true;
        wallet.cards[3].lastused = 100;
        wallet.cards[4].archive = true;
        let notes = NoteSearch::default();
        let ids = |order| {
            wallet
                .visible("", &notes, "", false, false, order)
                .iter()
                .map(|c| c.id)
                .collect::<Vec<_>>()
        };
        assert_eq!(ids(0), [2, 3, 1, 4]);
        assert_eq!(ids(1), [2, 4, 3, 1]);
        assert_eq!(ids(2), [2, 1, 3, 4]);
        assert_eq!(ids(3), [2, 4, 3, 1]);
        assert_eq!(
            wallet.visible("", &notes, "", true, false, 0)[0].store,
            "Hotel"
        );
        assert_eq!(wallet.visible("", &notes, "", false, true, 0).len(), 1);
        assert_eq!(
            wallet
                .visible("BOOK 週末 001", &notes, "本", false, false, 0)
                .len(),
            1
        );
        assert!(
            wallet
                .visible("book", &notes, "本", false, true, 0)
                .is_empty()
        );
    }
}
