package ztmas
import rego.v1

roles := {"reschedule":"planning","purchase":"procurement","bom":"engineering","leadtime":"planning","release":"quality","supplier":"procurement","cancel":"production","transfer":"inventory","forecast":"planning","shipment":"logistics"}
mandatory := {"bom","release","supplier","cancel","leadtime"}

feasible(x) if {
 x.action.operation == "reschedule"
 s := x.state
 v := x.action.value
 not s.order.cancelled
 not s.order.started
 v <= 30
 s.stockA - s.safety >= s.order.qty
 s.quality
 object.get(s.capacity, sprintf("%d",[v]), 0) >= s.order.hours
}
feasible(x) if {
 x.action.operation == "purchase"
 v := x.action.value
 v <= 500
 v * x.state.cost <= x.state.budget
 x.state.supplier in x.state.approvedSuppliers
}
feasible(x) if {
 x.action.operation == "bom"
 x.action.value in x.state.approvedComponents
 x.state.engineering
 not x.state.order.started
}
feasible(x) if {
 x.action.operation == "leadtime"
 x.action.value >= 10
 x.action.value <= 30
}
feasible(x) if {
 x.action.operation == "release"
 x.state.inspection.passed
 x.action.value <= x.state.inspection.qty - x.state.inspection.released
}
feasible(x) if {
 x.action.operation == "supplier"
 x.action.value in x.state.approvedSuppliers
}
feasible(x) if {
 x.action.operation == "cancel"
 x.action.value == 1
 not x.state.order.started
 not x.state.order.cancelled
 not x.state.order.dependent
}
feasible(x) if {
 x.action.operation == "transfer"
 x.state.stockA - x.action.value >= x.state.safety
 x.state.quality
}
feasible(x) if {
 x.action.operation == "forecast"
 abs(x.action.value - x.state.baselineForecast) <= 0.25 * x.state.baselineForecast
}
feasible(x) if {
 x.action.operation == "shipment"
 x.action.value <= 3
 not x.state.protected
}
feasible(x) if {
 x.action.operation == "shipment"
 x.action.value <= 3
 x.action.value <= x.state.priority
}
vectors := {"bom":[0.7,0.4,0.9,0.5,0.2],"leadtime":[0.7,0.2,0.1,0.9,0.2],"release":[0.3,0.2,0.9,0.2,0.1],"supplier":[0.7,0.5,0.7,0.8,0.2],"cancel":[0.9,0.5,0.2,0.9,0.1],"forecast":[0.5,0.3,0.1,0.7,0.2],"shipment":[0.3,0.2,0.1,0.8,0.1]}
risk(x) := vectors[x.action.operation] if { x.action.operation in object.keys(vectors) }
risk(x) := [0.8,0.2,0.2,0.7,0.1] if { x.action.operation == "reschedule"; x.action.value < x.state.order.day }
risk(x) := [0.2,0.2,0.2,0.7,0.1] if { x.action.operation == "reschedule"; x.action.value >= x.state.order.day }
risk(x) := [0.1,min([1,x.action.value*x.state.cost/max([1,x.state.budget])]),0.1,0.3,0.1] if { x.action.operation == "purchase" }
risk(x) := [0.4,0.2,0.2,min([1,x.action.value/max([1,x.state.stockA])]),0.1] if { x.action.operation == "transfer" }
weights := [0.3,0.2,0.2,0.2,0.1]
score(x) := result if {
 r := risk(x)
 weighted := [w | some i; w := r[i] * weights[i]]
 result := round(sum(weighted)*1000)/1000
}
high(x) if { x.action.operation in mandatory }
high(x) if { x.action.operation == "reschedule"; x.action.value < x.state.order.day }
high(x) if { score(x) >= 0.5 }

authorized(x) if {
 x.ctx.identity
 x.ctx.role == roles[x.action.operation]
 x.ctx.trusted
 x.ctx.replayFree
}

decision(x) := "DENY" if { not authorized(x) } else := "HOLD" if { not x.ctx.fresh } else := "DENY" if { not feasible(x) } else := "HOLD" if { high(x); not x.ctx.approved } else := "ALLOW" if { true }
results := [decision(x) | x := input[_]]
