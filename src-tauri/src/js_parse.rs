use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FlagEntry {
    pub key: String,
    pub value: Value,
    pub description: String,
    pub disabled: bool,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct FlagCategory {
    pub name: String,
    pub flags: Vec<FlagEntry>,
}

pub fn parse_js_default(src: &str) -> Value {
    let re = Regex::new(r"(?s)export\s+default\s+(\{.*\})\s*;?\s*$").unwrap();
    let Some(caps) = re.captures(src) else {
        return Value::Object(serde_json::Map::new());
    };
    let body = &caps[1];
    let cleaned = remove_trailing_commas(body);
    serde_json::from_str(&cleaned).unwrap_or(Value::Object(serde_json::Map::new()))
}

pub fn parse_flags_file(src: &str) -> Vec<FlagCategory> {
    let mut categories = Vec::new();
    let mut current = FlagCategory {
        name: "general".to_string(),
        flags: Vec::new(),
    };

    let cat_re = Regex::new(r"^//\s*(.+)$").unwrap();
    let commented_re = Regex::new(r"^//\s*(\w[\w]*)\s*:\s*(.*?)\s*,?\s*$").unwrap();
    let flag_re = Regex::new(r"^(\w[\w]*)\s*:\s*(.+?)\s*,?\s*(//\s*(.*))?$").unwrap();

    for line in src.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("export default") || trimmed == "};" || trimmed == "}" {
            continue;
        }

        if let Some(caps) = cat_re.captures(trimmed) {
            let cat_name = caps[1].trim().to_string();
            if !trimmed.contains(':') {
                if !current.flags.is_empty() || current.name != "general" {
                    categories.push(current);
                }
                current = FlagCategory {
                    name: cat_name,
                    flags: Vec::new(),
                };
                continue;
            }
        }

        if let Some(caps) = commented_re.captures(trimmed) {
            current.flags.push(FlagEntry {
                key: caps[1].to_string(),
                value: Value::Bool(false),
                description: String::new(),
                disabled: true,
            });
            continue;
        }

        if let Some(caps) = flag_re.captures(trimmed) {
            let key = caps[1].to_string();
            let raw_val = caps[2].trim();
            let value = parse_js_value(raw_val);
            let description = caps.get(4).map_or(String::new(), |m| m.as_str().trim().to_string());
            current.flags.push(FlagEntry {
                key,
                value,
                description,
                disabled: false,
            });
        }
    }

    if !current.flags.is_empty() {
        categories.push(current);
    }

    categories
}

pub fn serialize_flags_file(categories: &[FlagCategory]) -> String {
    let mut lines = vec!["export default {".to_string()];
    for (ci, cat) in categories.iter().enumerate() {
        if ci > 0 {
            lines.push(String::new());
        }
        lines.push(format!("  // {}", cat.name));
        for f in &cat.flags {
            if f.disabled {
                lines.push(format!("  // {}: {},", f.key, value_to_js(&f.value)));
                continue;
            }
            let desc = if f.description.is_empty() {
                String::new()
            } else {
                format!(" // {}", f.description)
            };
            lines.push(format!("  {}: {},{}", f.key, value_to_js(&f.value), desc));
        }
    }
    lines.push("};".to_string());
    lines.push(String::new());
    lines.join("\n")
}

pub fn parse_gamedef_file(src: &str) -> Option<Value> {
    let import_re = Regex::new(r#"import\s+\{[^}]*\}\s+from\s+['"][^'"]+['"];?\s*"#).unwrap();
    let cleaned = import_re.replace_all(src, "");
    let games_re = Regex::new(r"GAMES\.(\w+)").unwrap();
    let cleaned = games_re.replace_all(&cleaned, r#""GAMES.$1""#);
    let export_re = Regex::new(r"(?s)export\s+default\s+(\{.*\})\s*;?\s*$").unwrap();
    let caps = export_re.captures(&cleaned)?;
    let body = &caps[1];
    let comment_re1 = Regex::new(r"/\*[\s\S]*?\*/").unwrap();
    let comment_re2 = Regex::new(r"//.*$(?m)").unwrap();
    let no_comments = comment_re1.replace_all(body, "");
    let no_comments = comment_re2.replace_all(&no_comments, "");
    let cleaned = remove_trailing_commas(&no_comments);
    serde_json::from_str(&cleaned).ok()
}

pub fn serialize_gamedef_file(obj: &Value) -> String {
    let map = match obj.as_object() {
        Some(m) => m,
        None => return String::new(),
    };

    let mut lines = vec![
        "import { GAMES } from '@spriteworld/pokemon-data';".to_string(),
        String::new(),
        "export default {".to_string(),
    ];

    for (key, value) in map {
        if key == "game" {
            if let Some(s) = value.as_str() {
                if s.starts_with("GAMES.") {
                    lines.push(format!("  {}: {},", key, s));
                    continue;
                }
            }
        }
        if key == "starterMon" {
            if let Some(arr) = value.as_array() {
                let nums: Vec<String> = arr.iter().map(|v| v.to_string()).collect();
                lines.push(format!("  {}: [{}],", key, nums.join(", ")));
                continue;
            }
        }
        lines.push(format!("  {}: {},", key, serde_json::to_string(value).unwrap_or_default()));
    }

    lines.push("};".to_string());
    lines.push(String::new());
    lines.join("\n")
}

fn parse_js_value(raw: &str) -> Value {
    match raw {
        "true" => Value::Bool(true),
        "false" => Value::Bool(false),
        "null" => Value::Null,
        _ => {
            if let Ok(n) = raw.parse::<i64>() {
                Value::Number(n.into())
            } else if let Ok(n) = raw.parse::<f64>() {
                serde_json::Number::from_f64(n)
                    .map(Value::Number)
                    .unwrap_or(Value::Null)
            } else if (raw.starts_with('"') && raw.ends_with('"'))
                || (raw.starts_with('\'') && raw.ends_with('\''))
            {
                Value::String(raw[1..raw.len() - 1].to_string())
            } else {
                Value::String(raw.to_string())
            }
        }
    }
}

fn value_to_js(v: &Value) -> String {
    match v {
        Value::Bool(b) => b.to_string(),
        Value::Number(n) => n.to_string(),
        Value::String(s) => serde_json::to_string(s).unwrap_or_default(),
        Value::Null => "null".to_string(),
        _ => serde_json::to_string(v).unwrap_or_default(),
    }
}

fn remove_trailing_commas(s: &str) -> String {
    let re = Regex::new(r",(\s*[}\]])").unwrap();
    re.replace_all(s, "$1").to_string()
}
