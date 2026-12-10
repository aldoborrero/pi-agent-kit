# @aldoborrero/pi-tuicr

Launch code review sessions. Provides a tool for submitting code for review and receiving feedback.

## Usage

The extension registers a tool that the LLM can call to launch code reviews on git revisions. The tool takes over the terminal, so its prompt guidance tells the model to launch it only when you ask for a review.