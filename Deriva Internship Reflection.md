
## Who is Deriva Energy?
Deriva is a Renewable Energy Company that specializes in the creation and selling of energy. They do Solar and Wind. They manage the sites then they can either sell it as a whole or sell per MgW.
## What did I do?
I was a "data analyst intern", but what I really did was data engineering. I got a lot of experience with Databricks, Git, and Pyspark.

## How did it go?
My managers were soooooo cool. Kurt is an insanely chill guy who has so much experience, he was extremely sincere and straight to the point. John is like an extremely cool hippy guy. He goes hiking and is big on growing things. Both John and Kurt are extremely gifted and kind analysts.

The team of IT software analyst people is small. Only about 12 people are in the Github. There are some obvious bad apples though. The senior data scientist was extremely defensive of her code. I made a simple pull request once upon a time, and she talked to Jason (The Team Lead) and got my git access removed which was a HUGE stink. 2 days later he apologized and we all figured it out later. That burn sucked though.

I learned a lot about Databricks which is a very extremely commonly used data platform where businesses can host a front end for their databases, make transformations, and build new pipelines. From my perspective, I did a whole lotta data engineering on here. I learned a lot about it too. Here are some of the best practice take aways I learned:
- Medallion Structure.
	- The process of taking raw data (bronze), transformed data (silver), and lastly, completely clean data (gold)
- DevOPS
	- Developing tests for code and using git for version control and CICD
- Streaming data instead of batching data.
	- Stream data so it updates as it changes instead of waiting a day to do it all at once.

## What was my capstone?

My capstone was to automate data quality. To understand the capstone you gotta understand how Deriva did data storage. There's site level and unit level, Site level data is the site as a whole. Sometimes sites have outages, where it can't produce more power, and sometimes, communications go down, where there isn't any communication between the site and the database. 
Deriva **CANNOT** simply ignore these data quality issues since, if not fixed, the data will slowly become corrupted and effect things down stream, like lending, and PPAs. So my job was to programmatically find these two data quality imperfections.

### So how did I do it? 
I created a code repository on Github for version control, I then connected it to databricks for CICD. Then I started coding. I originally wanted to use Pandas (a python coding tool), but simply the amount of data is insane, about **18850** data points total **a day**. So I switched to Pyspark. Then I wrote simple instructions for the three data quality checks found: zero generation (outage), long curtailment, and flatlines (comms outage).

| Flag             | Meanings                                                                                                                                                                                                                                                                                                                                                                                                             |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zero Generation  | Asset reports zero energy while conditions indicate it should be generating (not curtailed, resource above cut-in, hardware available).                                                                                                                                                                                                                                                                              |
| Flatline         | Energy reading is identical to the previous interval under generating conditions, suggesting a stuck/stale sensor rather than real output. Readings stuck at zero are excluded. They are zero_generation, not flatline, and curtailment state does not gate the check. (Both pipelines now share these semantics; wind previously double-flagged stuck-at-zero readings and suppressed flatline during curtailment.) |
| Long Curtailment | Curtailment has been continuously active beyond an allowed duration.                                                                                                                                                                                                                                                                                                                                                 |
Once I wrote those checks it was as simple as implementing the pipeline. Used the medallion structure. I took the raw data, to a silver by transforming a few columns, like removing the year, month, hour, and minute columns then consolidating it all. Then applied those checks from before. Finally I presented the gold data into a single dashboard and an auto updating excel workflow for the stakeholder (john.)

## Lessons Learned
- Corporate coding culture does exist. Don't just pull request people because people can be protective of their code. Some people aren't but just don't risk it. Communicate first.
- Data Engineering and DevOPS is super cool and that might be what I want to do in the future.
- Renewables might be the future for me.
- There is SO much bad code out there. If you're reading this and starting your career, you could get a whole lotta value from just finding easy wins and pull requesting it.
