package io.github.sndiger.locationtester.core;

import java.util.List;

/** Outcome of one URL against one configuration. */
public record RouteResult(
        String path,
        Node server,
        String serverReason,
        Node location,
        String locationReason,
        boolean slashRedirect,
        List<Candidate> candidates,
        List<String> notes) {

    public enum Status { SELECTED, MATCHED_NOT_USED, NOT_REACHED, NO_MATCH, UNSUPPORTED }

    /** Every location of the chosen server and what happened to it. */
    public record Candidate(Node location, int depth, Status status, String explanation) {}
}
