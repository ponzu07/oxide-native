/// 画面の要素を深さ優先で並べ、1から始まる通し番号で操作と更新の対象を指定する。
pub struct View<M>(Vec<Node<M>>);

struct Node<M> {
    kind: Kind<M>,
    style: Style,
}

enum Kind<M> {
    Column(usize),
    Row(usize),
    Text(String),
    Button(String, M),
}

#[derive(PartialEq)]
struct Style {
    padding: f64,
    gap: f64,
    size: f64,
}

/// 子要素を縦に並べる。
pub fn col<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(Kind::Column, children)
}

/// 子要素を横に並べる。
pub fn row<M>(children: impl IntoIterator<Item = View<M>>) -> View<M> {
    View::group(Kind::Row, children)
}

pub fn text<M>(value: impl ToString) -> View<M> {
    View::new(Kind::Text(value.to_string()))
}

/// タップが成立したらメッセージを送る。
pub fn button<M>(label: impl ToString, message: M) -> View<M> {
    View::new(Kind::Button(label.to_string(), message))
}

impl<M> View<M> {
    fn new(kind: Kind<M>) -> Self {
        Self(vec![Node {
            kind,
            style: Style {
                padding: 0.0,
                gap: 0.0,
                size: 16.0,
            },
        }])
    }

    fn group(kind: fn(usize) -> Kind<M>, children: impl IntoIterator<Item = Self>) -> Self {
        let mut view = Self::new(kind(0));
        let mut count = 0;
        for child in children {
            view.0.extend(child.0);
            count += 1;
        }
        view.0[0].kind = kind(count);
        view
    }

    pub fn padding(mut self, padding: f64) -> Self {
        self.0[0].style.padding = padding;
        self
    }

    pub fn gap(mut self, gap: f64) -> Self {
        self.0[0].style.gap = gap;
        self
    }

    pub fn size(mut self, size: f64) -> Self {
        self.0[0].style.size = size;
        self
    }

    pub(crate) fn message(&self, id: u32) -> Option<&M> {
        match &self.0.get(id.checked_sub(1)? as usize)?.kind {
            Kind::Button(_, msg) => Some(msg),
            _ => None,
        }
    }

    pub(crate) fn encode(&self, previous: Option<&Self>, out: &mut Vec<f64>) {
        out.clear();
        if let Some(old) = previous {
            if self.text_changes(old, out) {
                return;
            }
            // 途中で構造の変化を検出した場合は、書き出し済みの文字の変更を捨てる。
            out.clear();
        }

        out.push(1.0);
        for (index, node) in self.0.iter().enumerate() {
            let kind = match node.kind {
                Kind::Column(_) => 1.0,
                Kind::Row(_) => 2.0,
                Kind::Text(_) => 3.0,
                Kind::Button(..) => 4.0,
            };
            let style = &node.style;
            out.extend([
                kind,
                (index + 1) as f64,
                style.padding,
                style.gap,
                style.size,
            ]);
            match &node.kind {
                Kind::Column(n) | Kind::Row(n) => out.push(*n as f64),
                Kind::Text(value) | Kind::Button(value, _) => encode_string(value, out),
            }
        }
    }

    fn text_changes(&self, old: &Self, out: &mut Vec<f64>) -> bool {
        if self.0.len() != old.0.len() {
            return false;
        }
        for (index, (new, old)) in self.0.iter().zip(&old.0).enumerate() {
            if new.style != old.style {
                return false;
            }
            match (&new.kind, &old.kind) {
                (Kind::Column(a), Kind::Column(b)) | (Kind::Row(a), Kind::Row(b)) if a == b => {}
                (Kind::Button(a, _), Kind::Button(b, _)) if a == b => {}
                (Kind::Text(a), Kind::Text(b)) => {
                    if a != b {
                        out.extend([2.0, (index + 1) as f64]);
                        encode_string(a, out);
                    }
                }
                _ => return false,
            }
        }
        true
    }
}

fn encode_string(value: &str, out: &mut Vec<f64>) {
    out.push(value.chars().count() as f64);
    out.extend(value.chars().map(|c| c as u32 as f64));
}
