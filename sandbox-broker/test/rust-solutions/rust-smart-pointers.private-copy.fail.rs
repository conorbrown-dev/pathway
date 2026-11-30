use std::cell::RefCell;
use std::rc::Rc;
use std::sync::{Arc, Mutex};

enum Path {
    End,
    Step(String, Box<Path>),
}

fn path_len(path: &Path) -> usize {
    match path {
        Path::End => 0,
        Path::Step(_, rest) => 1 + path_len(rest),
    }
}

fn new_roster() -> Rc<RefCell<Vec<String>>> {
    Rc::new(RefCell::new(Vec::new()))
}

fn enroll(roster: &Rc<RefCell<Vec<String>>>, name: &str) -> bool {
    let mut learners = roster.borrow_mut();
    if learners.iter().any(|learner| learner == name) {
        return false;
    }
    learners.push(name.to_string());
    true
}

fn roster_size(roster: &Rc<RefCell<Vec<String>>>) -> usize {
    roster.borrow().len()
}

fn new_counter() -> Arc<Mutex<usize>> {
    Arc::new(Mutex::new(0))
}

// Adds to a private copy of the value, so no other handle ever sees the change.
fn add_to_counter(counter: &Arc<Mutex<usize>>, amount: usize) -> usize {
    let copy = Arc::new(Mutex::new(*counter.lock().unwrap()));
    *copy.lock().unwrap() += amount;
    let total = *copy.lock().unwrap();
    total
}
